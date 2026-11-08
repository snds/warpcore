import { and, desc, eq } from "drizzle-orm";
import { classify, cluster, digestItemsFrom, type Finding, type LedgerIssue, needsReview, renderDigest, type SessionTrace, sessionReview } from "@warpcore/monitor";
import type { Db } from "../db/client";
import type { Collector } from "./collect";
import type { Ledger } from "./ledger";
import { monitorDigests } from "./schema";

export type Digest = { day: string; text: string; items: number; urgent: number; createdAt: string };

export type MonitorOptions = {
  db: Db;
  collector: Collector;
  ledger: Ledger;
  /** The UTC hour each day's digest is built at, for the 24 hours before it. 15 is 7 am in California. */
  digestHourUtc?: number;
  /** A session with nothing running and nothing new for this long has paused or ended, and gets its review. */
  idleMs?: number;
  /** How far back each sweep looks. Merges are idempotent, so overlap costs only reading. */
  lookbackMs?: number;
  sweepMs?: number;
  /** Called with what each sweep found in a session, after the ledger has it. M3 pauses and notifies from here. */
  onFindings?: (trace: SessionTrace, findings: Finding[], issues: Map<string, LedgerIssue>, changed: LedgerIssue[]) => Promise<void>;
  now?: () => number;
};

const DAY_MS = 24 * 60 * 60_000;

/** The 24 hours a digest built at `now` covers, ending at the latest digest hour. */
export function digestWindow(now: number, hourUtc: number): { from: Date; to: Date; day: string } {
  const end = new Date(now);
  end.setUTCHours(hourUtc, 0, 0, 0);
  if (end.getTime() > now) end.setTime(end.getTime() - DAY_MS);
  return { from: new Date(end.getTime() - DAY_MS), to: end, day: end.toISOString().slice(0, 10) };
}

/** The latest thing that happened in a session, as far as the trace shows. */
const lastActivity = (trace: SessionTrace) => [...trace.events.map((e) => e.at), ...trace.tasks.map((t) => t.updatedAt)].sort().at(-1) ?? null;
const stillGoing = (trace: SessionTrace) => trace.tasks.some((t) => t.state === "queued" || t.state === "running");

/**
 * The session monitor in the API. It reads and, from M3, pauses; it never edits anything a session made.
 * M1: rules over each active session, and a daily digest. M2: the ledger, and a review per session end.
 */
export function createMonitor(options: MonitorOptions) {
  const { db, collector, ledger } = options;
  const now = options.now ?? Date.now;
  const hourUtc = options.digestHourUtc ?? 15;
  const idleMs = options.idleMs ?? 10 * 60_000;
  const lookbackMs = options.lookbackMs ?? 60 * 60_000;

  /** Reads one session into the ledger, and reviews it if it has paused or ended. */
  async function take(trace: SessionTrace) {
    const findings = classify(trace);
    const issues = new Map<string, LedgerIssue>();
    const changed: LedgerIssue[] = [];
    for (const c of cluster(findings)) {
      const merged = await ledger.merge(trace.ownerSub, c, new Date(now()));
      issues.set(c.signature, merged.issue);
      if (merged.change === "new" || merged.change === "reopened") changed.push(merged.issue);
    }

    const through = lastActivity(trace);
    if (through && !stillGoing(trace) && now() - Date.parse(through) >= idleMs && needsReview(findings) && !(await ledger.hasReview(trace.sessionId, new Date(through)))) {
      const review = sessionReview({ sessionId: trace.sessionId, title: trace.title ?? null, through, findings, issues });
      if (review) await ledger.saveReview(trace.ownerSub, review);
    }
    await options.onFindings?.(trace, findings, issues, changed);
    return findings;
  }

  const monitor = {
    /** What the rules find in one of the viewer's sessions now. Null if it isn't theirs or isn't personal. */
    async findings(ownerSub: string, sessionId: string): Promise<Finding[] | null> {
      const trace = await collector.trace(sessionId, new Date(now()));
      if (!trace || trace.ownerSub !== ownerSub) return null;
      return classify(trace);
    },

    /** Reads every personal session active since the lookback into the ledger. Returns how many. */
    async scan(): Promise<number> {
      const to = new Date(now() + 1);
      let read = 0;
      for (const { sessionId } of await collector.active(new Date(to.getTime() - lookbackMs), to)) {
        const trace = await collector.trace(sessionId, new Date(now()));
        if (!trace) continue;
        await take(trace);
        read++;
      }
      return read;
    },

    /** Builds and keeps each owner's digest: open issues with something the last digest didn't show. */
    async buildDigests(): Promise<number> {
      const { from, to, day } = digestWindow(now(), hourUtc);
      // The window's sessions go into the ledger first, in case a sweep missed one.
      const owners = new Set<string>();
      for (const { sessionId, ownerSub } of await collector.active(from, to)) {
        owners.add(ownerSub);
        const trace = await collector.trace(sessionId, new Date(now()));
        if (trace) await take(trace);
      }
      for (const ownerSub of owners) {
        const open = await ledger.list(ownerSub, "open");
        const items = digestItemsFrom(open);
        const { text } = renderDigest({ title: `Monitor digest · ${day}`, items });
        const urgent = items.filter((i) => i.severity === "urgent").length;
        await db
          .insert(monitorDigests)
          .values({ ownerSub, day, body: text, items: items.length, urgent })
          .onConflictDoUpdate({ target: [monitorDigests.ownerSub, monitorDigests.day], set: { body: text, items: items.length, urgent, createdAt: new Date(now()) } });
        await ledger.markDigested(ownerSub, open.filter((i) => items.some((item) => item.id === i.id)));
      }
      return owners.size;
    },

    async latestDigest(ownerSub: string): Promise<Digest | null> {
      const [row] = await db.select().from(monitorDigests).where(and(eq(monitorDigests.ownerSub, ownerSub), eq(monitorDigests.partition, "personal"))).orderBy(desc(monitorDigests.day)).limit(1);
      return row ? { day: row.day, text: row.body, items: row.items, urgent: row.urgent, createdAt: row.createdAt.toISOString() } : null;
    },

    /** One pass: the ledger catches up, then the day's digests once the digest hour has passed. */
    async sweep(): Promise<void> {
      await monitor.scan();
      const { day } = digestWindow(now(), hourUtc);
      const [done] = await db.select({ id: monitorDigests.id }).from(monitorDigests).where(eq(monitorDigests.day, day)).limit(1);
      if (!done) await monitor.buildDigests();
    },

    startSweeping() {
      let busy = false;
      const timer = setInterval(() => {
        if (busy) return;
        busy = true;
        void monitor
          .sweep()
          .catch((error: unknown) => console.error(`monitor sweep failed: ${error instanceof Error ? error.name : "unknown"}`))
          .finally(() => (busy = false));
      }, options.sweepMs ?? 20_000);
      timer.unref?.();
      return () => clearInterval(timer);
    },
  };
  return monitor;
}

export type Monitor = ReturnType<typeof createMonitor>;
