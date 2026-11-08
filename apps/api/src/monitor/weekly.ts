import { and, desc, eq, gte, isNull } from "drizzle-orm";
import { crossPartition, type LedgerIssue, weekOf, weeklyReport, weeklyStats, weeksEnding } from "@warpcore/monitor";
import type { Db } from "../db/client";
import { sessions, tasks } from "../db/schema";
import type { Ledger } from "./ledger";
import { monitorWeekly } from "./schema";

const WEEK_MS = 7 * 86_400_000;
/** Weeks of velocity each report shows: enough to see two drops in a row. */
const WEEKS = 4;

export type Weekly = { week: string; partition: "personal" | "work"; text: string; velocityDropping: boolean; openFixes: number; createdAt: string };

/** The week a report built at `now` covers: the last full week, Monday to Sunday. */
export const reportWeek = (now: number) => weekOf(new Date(now - WEEK_MS).toISOString());

/**
 * M4's weekly report, per owner and partition, from metadata (tasks and sessions) and that partition's
 * ledger. A work report goes in the work store sealed, like everything else there.
 */
export function createWeekly(db: Db, ledgers: { personal: Ledger; work: Ledger | null }) {
  const binding = (ownerSub: string, partition: string, week: string) => `monitor:${ownerSub}:${partition}:${week}:weekly`;
  const ledgerFor = (partition: "personal" | "work") => (partition === "work" ? ledgers.work : ledgers.personal);

  async function build(ownerSub: string, partition: "personal" | "work", week: string, now: number): Promise<void> {
    const ledger = ledgerFor(partition);
    if (!ledger) return;
    const weeks = weeksEnding(`${week}T12:00:00.000Z`, WEEKS);
    const since = new Date(`${weeks[0]}T00:00:00.000Z`);
    const mine = and(eq(sessions.ownerSub, ownerSub), eq(sessions.partition, partition));
    const taskRows = await db
      .select({ sessionId: tasks.sessionId, state: tasks.state, createdAt: tasks.createdAt, endedAt: tasks.endedAt })
      .from(tasks)
      .innerJoin(sessions, eq(sessions.id, tasks.sessionId))
      .where(and(mine, gte(tasks.updatedAt, since)));
    const sessionRows = await db.select({ id: sessions.id, activeAt: sessions.updatedAt }).from(sessions).where(and(mine, gte(sessions.updatedAt, since)));
    const open = await ledger.list(ownerSub, "open");
    const rework: { sessionId: string; at: string }[] = [];
    for (const issue of open.filter((i) => i.code === "CONV-008")) {
      const found = await ledger.get(ownerSub, issue.id);
      for (const link of found?.links ?? []) rework.push({ sessionId: link.sessionId, at: issue.lastSeen });
    }
    const stats = weeklyStats({
      weeks,
      tasks: taskRows.map((t) => ({ sessionId: t.sessionId, state: t.state, createdAt: t.createdAt.toISOString(), endedAt: t.endedAt?.toISOString() ?? null })),
      sessions: sessionRows.map((s) => ({ id: s.id, activeAt: s.activeAt.toISOString() })),
      reworkSessionIds: rework,
    });
    // "Cross-partition patterns only": codes, compared here, and nothing else crosses.
    const other: LedgerIssue[] = (await ledgerFor(partition === "work" ? "personal" : "work")?.list(ownerSub, "open")) ?? [];
    const shared = partition === "work" ? crossPartition(other, open) : crossPartition(open, other);
    const report = weeklyReport({ partition, stats, open, crossPartition: shared, now });
    const body = ledger.seal(report.text, binding(ownerSub, partition, week))!;
    await db
      .insert(monitorWeekly)
      .values({ ownerSub, partition, week, body, velocityDropping: report.velocityDropping, openFixes: report.openFixes })
      .onConflictDoUpdate({ target: [monitorWeekly.ownerSub, monitorWeekly.partition, monitorWeekly.week], set: { body, velocityDropping: report.velocityDropping, openFixes: report.openFixes, createdAt: new Date(now), sentAt: null } });
  }

  return {
    /** Builds last week's reports for every owner active in it, in each partition with a store. */
    async buildAll(now: number): Promise<number> {
      const week = reportWeek(now);
      const since = new Date(Date.parse(`${week}T00:00:00.000Z`) - (WEEKS - 1) * WEEK_MS);
      let built = 0;
      for (const partition of ["personal", "work"] as const) {
        if (!ledgerFor(partition)) continue;
        const owners = await db.selectDistinct({ ownerSub: sessions.ownerSub }).from(sessions).where(and(eq(sessions.partition, partition), gte(sessions.updatedAt, since)));
        for (const { ownerSub } of owners) {
          await build(ownerSub, partition, week, now);
          built++;
        }
      }
      return built;
    },

    async has(week: string): Promise<boolean> {
      const [row] = await db.select({ id: monitorWeekly.id }).from(monitorWeekly).where(eq(monitorWeekly.week, week)).limit(1);
      return Boolean(row);
    },

    async latest(ownerSub: string, partition: "personal" | "work"): Promise<Weekly | null> {
      const ledger = ledgerFor(partition);
      if (!ledger) return null;
      const [row] = await db.select().from(monitorWeekly).where(and(eq(monitorWeekly.ownerSub, ownerSub), eq(monitorWeekly.partition, partition))).orderBy(desc(monitorWeekly.week)).limit(1);
      return row ? { week: row.week, partition, text: ledger.open(row.body, binding(ownerSub, partition, row.week))!, velocityDropping: row.velocityDropping, openFixes: row.openFixes, createdAt: row.createdAt.toISOString() } : null;
    },

    async unsent(): Promise<{ id: string; partition: "personal" | "work"; text: string }[]> {
      const rows = await db.select().from(monitorWeekly).where(isNull(monitorWeekly.sentAt)).orderBy(monitorWeekly.createdAt).limit(20);
      return rows.flatMap((row) => {
        const partition = row.partition === "work" ? "work" : "personal";
        const ledger = ledgerFor(partition);
        return ledger ? [{ id: row.id, partition, text: ledger.open(row.body, binding(row.ownerSub, partition, row.week))! }] : [];
      });
    },

    async markSent(id: string, at: Date) {
      await db.update(monitorWeekly).set({ sentAt: at }).where(eq(monitorWeekly.id, id));
    },
  };
}

export type WeeklyStore = ReturnType<typeof createWeekly>;
