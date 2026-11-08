import { and, desc, eq } from "drizzle-orm";
import { classify, type Finding, itemsFromFindings, renderDigest } from "@warpcore/monitor";
import type { Db } from "../db/client";
import type { Collector } from "./collect";
import { monitorDigests } from "./schema";

export type Digest = { day: string; text: string; items: number; urgent: number; createdAt: string };

export type MonitorOptions = {
  db: Db;
  collector: Collector;
  /** The UTC hour each day's digest is built at, for the 24 hours before it. 15 is 7 am in California. */
  digestHourUtc?: number;
  sweepMs?: number;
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

/**
 * The session monitor in the API. It reads and, from M3, pauses; it never edits anything a session made.
 * M1: rules over each active session, and a daily digest.
 */
export function createMonitor(options: MonitorOptions) {
  const { db, collector } = options;
  const now = options.now ?? Date.now;
  const hourUtc = options.digestHourUtc ?? 15;

  /** Every finding in the personal sessions active in a window, by owner. */
  async function findingsIn(from: Date, to: Date): Promise<Map<string, Finding[]>> {
    const byOwner = new Map<string, Finding[]>();
    for (const { sessionId, ownerSub } of await collector.active(from, to)) {
      const trace = await collector.trace(sessionId, new Date(now()));
      if (!trace) continue;
      byOwner.set(ownerSub, [...(byOwner.get(ownerSub) ?? []), ...classify(trace)]);
    }
    return byOwner;
  }

  const monitor = {
    /** What the rules find in one of the viewer's sessions now. Null if it isn't theirs or isn't personal. */
    async findings(ownerSub: string, sessionId: string): Promise<Finding[] | null> {
      const trace = await collector.trace(sessionId, new Date(now()));
      if (!trace || trace.ownerSub !== ownerSub) return null;
      return classify(trace);
    },

    /** Builds and keeps the digest for the window ending at the latest digest hour, for everyone active in it. */
    async buildDigests(): Promise<number> {
      const { from, to, day } = digestWindow(now(), hourUtc);
      let built = 0;
      for (const [ownerSub, findings] of await findingsIn(from, to)) {
        const items = itemsFromFindings(findings);
        const { text } = renderDigest({ title: `Monitor digest · ${day}`, items });
        const urgent = items.filter((i) => i.severity === "urgent").length;
        await db
          .insert(monitorDigests)
          .values({ ownerSub, day, body: text, items: items.length, urgent })
          .onConflictDoUpdate({ target: [monitorDigests.ownerSub, monitorDigests.day], set: { body: text, items: items.length, urgent, createdAt: new Date(now()) } });
        built++;
      }
      return built;
    },

    async latestDigest(ownerSub: string): Promise<Digest | null> {
      const [row] = await db.select().from(monitorDigests).where(and(eq(monitorDigests.ownerSub, ownerSub), eq(monitorDigests.partition, "personal"))).orderBy(desc(monitorDigests.day)).limit(1);
      return row ? { day: row.day, text: row.body, items: row.items, urgent: row.urgent, createdAt: row.createdAt.toISOString() } : null;
    },

    /** One pass: builds the day's digests once the digest hour has passed. */
    async sweep(): Promise<void> {
      const { day } = digestWindow(now(), hourUtc);
      const [done] = await db.select({ id: monitorDigests.id }).from(monitorDigests).where(eq(monitorDigests.day, day)).limit(1);
      if (!done) await monitor.buildDigests();
    },

    startSweeping() {
      const timer = setInterval(() => void monitor.sweep().catch((error: unknown) => console.error(`monitor sweep failed: ${error instanceof Error ? error.name : "unknown"}`)), options.sweepMs ?? 60_000);
      timer.unref?.();
      return () => clearInterval(timer);
    },
  };
  return monitor;
}

export type Monitor = ReturnType<typeof createMonitor>;
