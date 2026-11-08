import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { type Cluster, closeIssue, type Drafter, type LedgerIssue, ledgerId, mergeIssue, type Note, type Receipt, ruleDrafter, type RuleCode, type SessionReview } from "@warpcore/monitor";
import type { Db } from "../db/client";
import { attention, markTriageOpened } from "./attention";
import type { Sealer } from "../sources/seal";
import { monitorIssues, monitorLinks, monitorReviews, monitorWorkIssues, monitorWorkLinks, monitorWorkReviews } from "./schema";

type IssueRow = typeof monitorIssues.$inferSelect;

export function toIssue(row: IssueRow, prefix = "MON", excerpt: (row: IssueRow) => string | null = (r) => r.excerpt): LedgerIssue {
  return {
    id: `${prefix}${ledgerId(row.number).slice(3)}`,
    signature: row.signature,
    code: row.code as RuleCode,
    severity: row.severity as LedgerIssue["severity"],
    category: row.category as LedgerIssue["category"],
    title: row.title,
    excerpt: excerpt(row),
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

/** `MON-0012` to 12, or null for anything else. Work issues are `WRK-0012`. */
export const ledgerNumber = (id: string, prefix = "MON") => (new RegExp(`^${prefix}-[0-9]{1,9}$`).test(id) ? Number(id.slice(prefix.length + 1)) : null);

/**
 * Which store a ledger keeps: the personal one, or M4's sealed work store. The work tables have the same
 * columns as the personal ones, so the same queries serve both; only names, checks and sealing differ.
 */
export type LedgerStore = {
  partition: "personal" | "work";
  prefix: "MON" | "WRK";
  issues: typeof monitorIssues;
  links: typeof monitorLinks;
  reviews: typeof monitorReviews;
  /** Seals quotes and review text. Required for work, absent for personal. */
  sealer: Sealer | null;
};

export const PERSONAL_STORE: LedgerStore = { partition: "personal", prefix: "MON", issues: monitorIssues, links: monitorLinks, reviews: monitorReviews, sealer: null };

/** The work store. It exists only with MONITOR_WORK_KEY: no key, no work store. */
export const workStore = (sealer: Sealer): LedgerStore => ({
  partition: "work",
  prefix: "WRK",
  // Same columns, different table: see `issueColumns`.
  issues: monitorWorkIssues as unknown as typeof monitorIssues,
  links: monitorWorkLinks as unknown as typeof monitorLinks,
  reviews: monitorWorkReviews as unknown as typeof monitorReviews,
  sealer,
});

const PENDING = "MON-pending";

/** The ledger in Postgres: always through its owner, and only in its own store. */
export function createLedger(db: Db, draft: Drafter = ruleDrafter, store: LedgerStore = PERSONAL_STORE) {
  const { issues: monitorIssues, links: monitorLinks, reviews: monitorReviews, sealer, prefix } = store;
  if (store.partition === "work" && !sealer) throw new Error("The work store needs MONITOR_WORK_KEY.");
  const mine = (ownerSub: string) => and(eq(monitorIssues.ownerSub, ownerSub), eq(monitorIssues.partition, store.partition));
  // Sealed text is base64 in a text column, bound to its owner and row so it opens nowhere else.
  const seal = (plain: string | null, binding: string) => (plain === null || !sealer ? plain : Buffer.from(sealer.seal(plain, binding)).toString("base64"));
  const open = (stored: string | null, binding: string) => (stored === null || !sealer ? stored : sealer.open(new Uint8Array(Buffer.from(stored, "base64")), binding));
  const excerptBinding = (row: { ownerSub: string; signature: string }) => `monitor:${row.ownerSub}:${row.signature}:excerpt`;
  const reviewBinding = (ownerSub: string, sessionId: string, through: string) => `monitor:${ownerSub}:${sessionId}:${through}:review`;
  const issueOf = (row: IssueRow) => toIssue(row, prefix, (r) => open(r.excerpt, excerptBinding(r)));
  const cols = (ownerSub: string, issue: LedgerIssue) => ({ ...columns(ownerSub, issue), partition: store.partition, excerpt: seal(issue.excerpt, excerptBinding({ ownerSub, signature: issue.signature })) });
  const byNumber = async (ownerSub: string, id: string) => {
    const n = ledgerNumber(id, prefix);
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

        const prior = found ? issueOf(found) : null;
        const row = found ?? (await tx.insert(monitorIssues).values(cols(ownerSub, mergeIssue(null, cluster, { links: 0, sessions: 0 }, draft, () => PENDING, now.toISOString()).issue)).returning())[0]!;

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
          .set({ ...cols(ownerSub, merged.issue), updatedAt: now })
          .where(eq(monitorIssues.id, row.id))
          .returning();
        return { issue: issueOf(saved!), change: merged.change };
      });
    },

    async list(ownerSub: string, status?: "open" | "closed"): Promise<LedgerIssue[]> {
      const rows = await db
        .select()
        .from(monitorIssues)
        .where(status ? and(mine(ownerSub), eq(monitorIssues.status, status)) : mine(ownerSub))
        .orderBy(desc(monitorIssues.lastSeen));
      return rows.map(issueOf);
    },

    async get(ownerSub: string, id: string): Promise<{ issue: LedgerIssue; links: { sessionId: string; taskId: string | null; ref: string }[] } | null> {
      const row = await byNumber(ownerSub, id);
      if (!row) return null;
      const links = await db.select({ sessionId: monitorLinks.sessionId, taskId: monitorLinks.taskId, ref: monitorLinks.ref }).from(monitorLinks).where(eq(monitorLinks.issueId, row.id));
      return { issue: issueOf(row), links };
    },

    async note(ownerSub: string, id: string, note: Note): Promise<LedgerIssue | null> {
      const row = await byNumber(ownerSub, id);
      if (!row) return null;
      const [saved] = await db
        .update(monitorIssues)
        .set({ notes: sql`${monitorIssues.notes} || ${JSON.stringify([note])}::jsonb`, updatedAt: new Date() })
        .where(eq(monitorIssues.id, row.id))
        .returning();
      return issueOf(saved!);
    },

    /** Closes on a receipt only, and releases what it kept: its links and its excerpt. */
    async close(ownerSub: string, id: string, receipt: Receipt | null): Promise<LedgerIssue | null> {
      const row = await byNumber(ownerSub, id);
      if (!row) return null;
      const closed = closeIssue(issueOf(row), receipt);
      return db.transaction(async (tx) => {
        await tx.delete(monitorLinks).where(eq(monitorLinks.issueId, row.id));
        const [saved] = await tx
          .update(monitorIssues)
          .set({ status: "closed", receipt: closed.receipt, notes: closed.notes, excerpt: null, sessions: 0, updatedAt: new Date() })
          .where(eq(monitorIssues.id, row.id))
          .returning();
        return issueOf(saved!);
      });
    },

    /** After a digest shows them. */
    async markDigested(ownerSub: string, issues: LedgerIssue[]) {
      for (const issue of issues) {
        const n = ledgerNumber(issue.id, prefix);
        if (n !== null) await db.update(monitorIssues).set({ digestedCount: issue.count }).where(and(mine(ownerSub), eq(monitorIssues.number, n)));
      }
    },

    async setLinearId(ownerSub: string, id: string, linearId: string) {
      const n = ledgerNumber(id, prefix);
      if (n !== null) await db.update(monitorIssues).set({ linearId }).where(and(mine(ownerSub), eq(monitorIssues.number, n)));
    },

    /** True if it was new: a session's review for the same activity is kept once. */
    async saveReview(ownerSub: string, review: SessionReview): Promise<boolean> {
      const rows = await db
        .insert(monitorReviews)
        .values({ ownerSub, partition: store.partition, sessionId: review.sessionId, through: new Date(review.through), worst: review.worst, issueIds: review.issueIds, body: seal(review.text, reviewBinding(ownerSub, review.sessionId, new Date(review.through).toISOString()))! })
        .onConflictDoNothing()
        .returning({ id: monitorReviews.id });
      return rows.length > 0;
    },

    async hasReview(sessionId: string, through: Date): Promise<boolean> {
      const [row] = await db.select({ id: monitorReviews.id }).from(monitorReviews).where(and(eq(monitorReviews.sessionId, sessionId), eq(monitorReviews.through, through))).limit(1);
      return Boolean(row);
    },

    /** w6-03: what the banner shows. */
    attention: (ownerSub: string, appUrl: string, withWork = false) => (store.partition === "personal" ? attention(db, ownerSub, appUrl, withWork) : Promise.resolve({ paused: [], flagged: [] })),
    triageOpened: (ownerSub: string, id: string, at: Date, withWork = false) => (store.partition === "personal" ? markTriageOpened(db, ownerSub, id, at, withWork) : Promise.resolve(false)),

    async latestReview(ownerSub: string, sessionId: string) {
      const [row] = await db
        .select()
        .from(monitorReviews)
        .where(and(eq(monitorReviews.ownerSub, ownerSub), eq(monitorReviews.sessionId, sessionId), eq(monitorReviews.partition, store.partition)))
        .orderBy(desc(monitorReviews.through))
        .limit(1);
      return row ? { sessionId: row.sessionId, through: row.through.toISOString(), worst: row.worst, issueIds: row.issueIds, text: open(row.body, reviewBinding(ownerSub, row.sessionId, row.through.toISOString()))!, sentAt: row.sentAt?.toISOString() ?? null } : null;
    },

    /** M4: reviews not yet sent to a Claude review session, oldest first, opened for sending. */
    async unsentReviews(limit = 20): Promise<{ id: string; ownerSub: string; text: string }[]> {
      const rows = await db.select().from(monitorReviews).where(and(eq(monitorReviews.partition, store.partition), isNull(monitorReviews.sentAt))).orderBy(monitorReviews.createdAt).limit(limit);
      return rows.map((row) => ({ id: row.id, ownerSub: row.ownerSub, text: open(row.body, reviewBinding(row.ownerSub, row.sessionId, row.through.toISOString()))! }));
    },

    async markReviewSent(id: string, at: Date) {
      await db.update(monitorReviews).set({ sentAt: at }).where(eq(monitorReviews.id, id));
    },

    /** Which store this is, and its sealing, for the weekly report kept beside it. */
    partition: store.partition,
    seal,
    open,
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
