import { and, desc, eq, sql } from "drizzle-orm";
import { type Cluster, closeIssue, type Drafter, type LedgerIssue, ledgerId, mergeIssue, type Note, type Receipt, ruleDrafter, type RuleCode, type SessionReview } from "@warpcore/monitor";
import type { Db } from "../db/client";
import { attention, markTriageOpened } from "./attention";
import { monitorIssues, monitorLinks, monitorReviews } from "./schema";

type IssueRow = typeof monitorIssues.$inferSelect;

export function toIssue(row: IssueRow): LedgerIssue {
  return {
    id: ledgerId(row.number),
    signature: row.signature,
    code: row.code as RuleCode,
    severity: row.severity as LedgerIssue["severity"],
    category: row.category as LedgerIssue["category"],
    title: row.title,
    excerpt: row.excerpt,
    count: row.count,
    sessions: row.sessions,
    firstSeen: row.firstSeen.toISOString(),
    lastSeen: row.lastSeen.toISOString(),
    status: row.status === "closed" ? "closed" : "open",
    notes: row.notes,
    receipt: row.receipt ?? null,
    digestedCount: row.digestedCount,
    linearId: row.linearId,
  };
}

/** `MON-0012` to 12, or null for anything else. */
export const ledgerNumber = (id: string) => (/^MON-\d{1,9}$/.test(id) ? Number(id.slice(4)) : null);

const PENDING = "MON-pending";

/** The ledger in Postgres: always through its owner, personal only. */
export function createLedger(db: Db, draft: Drafter = ruleDrafter) {
  const mine = (ownerSub: string) => and(eq(monitorIssues.ownerSub, ownerSub), eq(monitorIssues.partition, "personal"));
  const byNumber = async (ownerSub: string, id: string) => {
    const n = ledgerNumber(id);
    if (n === null) return null;
    const [row] = await db.select().from(monitorIssues).where(and(mine(ownerSub), eq(monitorIssues.number, n)));
    return row ?? null;
  };

  return {
    /** Takes a cluster into the ledger. Reading the same turns twice changes nothing. */
    async merge(ownerSub: string, cluster: Cluster, now: Date): Promise<{ issue: LedgerIssue; change: "new" | "changed" | "reopened" | "none" }> {
      return db.transaction(async (tx) => {
        const [found] = await tx.select().from(monitorIssues).where(and(mine(ownerSub), eq(monitorIssues.signature, cluster.signature)));
        const knownSessions = found ? new Set((await tx.selectDistinct({ s: monitorLinks.sessionId }).from(monitorLinks).where(eq(monitorLinks.issueId, found.id))).map((r) => r.s)) : new Set<string>();

        const prior = found ? toIssue(found) : null;
        const row = found ?? (await tx.insert(monitorIssues).values(columns(ownerSub, mergeIssue(null, cluster, { links: 0, sessions: 0 }, draft, () => PENDING, now.toISOString()).issue)).returning())[0]!;

        const inserted = await tx
          .insert(monitorLinks)
          .values(cluster.links.map((l) => ({ issueId: row.id, sessionId: l.sessionId, taskId: l.taskId, ref: l.ref })))
          .onConflictDoNothing()
          .returning({ sessionId: monitorLinks.sessionId });
        if (prior && inserted.length === 0) return { issue: prior, change: "none" as const };
        const added = { links: inserted.length, sessions: new Set(inserted.map((r) => r.sessionId).filter((s) => !knownSessions.has(s))).size };
        // A closed issue's links were released, so its sessions count again from what's linked now.
        const base = prior && prior.status === "closed" ? { ...prior, sessions: 0 } : prior;
        const merged = mergeIssue(base, cluster, added, draft, () => PENDING, now.toISOString());
        const [saved] = await tx
          .update(monitorIssues)
          .set({ ...columns(ownerSub, merged.issue), updatedAt: now })
          .where(eq(monitorIssues.id, row.id))
          .returning();
        return { issue: toIssue(saved!), change: merged.change };
      });
    },

    async list(ownerSub: string, status?: "open" | "closed"): Promise<LedgerIssue[]> {
      const rows = await db
        .select()
        .from(monitorIssues)
        .where(status ? and(mine(ownerSub), eq(monitorIssues.status, status)) : mine(ownerSub))
        .orderBy(desc(monitorIssues.lastSeen));
      return rows.map(toIssue);
    },

    async get(ownerSub: string, id: string): Promise<{ issue: LedgerIssue; links: { sessionId: string; taskId: string | null; ref: string }[] } | null> {
      const row = await byNumber(ownerSub, id);
      if (!row) return null;
      const links = await db.select({ sessionId: monitorLinks.sessionId, taskId: monitorLinks.taskId, ref: monitorLinks.ref }).from(monitorLinks).where(eq(monitorLinks.issueId, row.id));
      return { issue: toIssue(row), links };
    },

    async note(ownerSub: string, id: string, note: Note): Promise<LedgerIssue | null> {
      const row = await byNumber(ownerSub, id);
      if (!row) return null;
      const [saved] = await db
        .update(monitorIssues)
        .set({ notes: sql`${monitorIssues.notes} || ${JSON.stringify([note])}::jsonb`, updatedAt: new Date() })
        .where(eq(monitorIssues.id, row.id))
        .returning();
      return toIssue(saved!);
    },

    /** Closes on a receipt only, and releases what it kept: its links and its excerpt. */
    async close(ownerSub: string, id: string, receipt: Receipt | null): Promise<LedgerIssue | null> {
      const row = await byNumber(ownerSub, id);
      if (!row) return null;
      const closed = closeIssue(toIssue(row), receipt);
      return db.transaction(async (tx) => {
        await tx.delete(monitorLinks).where(eq(monitorLinks.issueId, row.id));
        const [saved] = await tx
          .update(monitorIssues)
          .set({ status: "closed", receipt: closed.receipt, notes: closed.notes, excerpt: null, sessions: 0, updatedAt: new Date() })
          .where(eq(monitorIssues.id, row.id))
          .returning();
        return toIssue(saved!);
      });
    },

    /** After a digest shows them. */
    async markDigested(ownerSub: string, issues: LedgerIssue[]) {
      for (const issue of issues) {
        const n = ledgerNumber(issue.id);
        if (n !== null) await db.update(monitorIssues).set({ digestedCount: issue.count }).where(and(mine(ownerSub), eq(monitorIssues.number, n)));
      }
    },

    async setLinearId(ownerSub: string, id: string, linearId: string) {
      const n = ledgerNumber(id);
      if (n !== null) await db.update(monitorIssues).set({ linearId }).where(and(mine(ownerSub), eq(monitorIssues.number, n)));
    },

    /** True if it was new: a session's review for the same activity is kept once. */
    async saveReview(ownerSub: string, review: SessionReview): Promise<boolean> {
      const rows = await db
        .insert(monitorReviews)
        .values({ ownerSub, sessionId: review.sessionId, through: new Date(review.through), worst: review.worst, issueIds: review.issueIds, body: review.text })
        .onConflictDoNothing()
        .returning({ id: monitorReviews.id });
      return rows.length > 0;
    },

    async hasReview(sessionId: string, through: Date): Promise<boolean> {
      const [row] = await db.select({ id: monitorReviews.id }).from(monitorReviews).where(and(eq(monitorReviews.sessionId, sessionId), eq(monitorReviews.through, through))).limit(1);
      return Boolean(row);
    },

    /** w6-03: what the banner shows. */
    attention: (ownerSub: string, appUrl: string) => attention(db, ownerSub, appUrl),
    triageOpened: (ownerSub: string, id: string, at: Date) => markTriageOpened(db, ownerSub, id, at),

    async latestReview(ownerSub: string, sessionId: string) {
      const [row] = await db
        .select()
        .from(monitorReviews)
        .where(and(eq(monitorReviews.ownerSub, ownerSub), eq(monitorReviews.sessionId, sessionId), eq(monitorReviews.partition, "personal")))
        .orderBy(desc(monitorReviews.through))
        .limit(1);
      return row ? { sessionId: row.sessionId, through: row.through.toISOString(), worst: row.worst, issueIds: row.issueIds, text: row.body, sentAt: row.sentAt?.toISOString() ?? null } : null;
    },
  };
}

function columns(ownerSub: string, issue: LedgerIssue) {
  return {
    ownerSub,
    signature: issue.signature,
    code: issue.code,
    severity: issue.severity,
    category: issue.category,
    title: issue.title,
    excerpt: issue.excerpt,
    count: issue.count,
    sessions: issue.sessions,
    firstSeen: new Date(issue.firstSeen),
    lastSeen: new Date(issue.lastSeen),
    status: issue.status,
    notes: issue.notes,
    receipt: issue.receipt,
  };
}

export type Ledger = ReturnType<typeof createLedger>;
