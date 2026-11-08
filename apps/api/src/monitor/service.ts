import { and, desc, eq, isNull } from "drizzle-orm";
import {
  APPROVAL_RECORD,
  type ApprovalRecord,
  type ClassifyOptions,
  clearFor,
  classify,
  cluster,
  type ConversationReviewer,
  type CustomerScrubber,
  digestItemsFrom,
  type Finding,
  fromModel,
  type LedgerIssue,
  needsReview,
  renderDigest,
  type ReviewSender,
  type ReviewTurn,
  RULES,
  scrub,
  sendReview,
  type SessionTrace,
  sessionReview,
} from "@warpcore/monitor";
import type { Db } from "../db/client";
import type { Collector, WorkCollector } from "./collect";
import type { Ledger } from "./ledger";
import { monitorDigests } from "./schema";
import { reportWeek, type WeeklyStore } from "./weekly";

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
  /**
   * M4: the work partition. Present only with MONITOR_WORK_KEY: its collector reads under the approval
   * record, its ledger is the sealed work store, and `clean` takes customer data out first.
   */
  work?: { collector: WorkCollector; ledger: Ledger; clean: CustomerScrubber } | null;
  /** M4: the approval record. The README's, unless a test says otherwise. */
  record?: ApprovalRecord;
  /** M4: the local model's conversation pass. Null until Sean connects one; rules run either way. */
  reviewer?: ConversationReviewer | null;
  /** M4: the Claude reviewer that reviews, digests and weekly reports go to. Null until Sean connects one. */
  sender?: ReviewSender | null;
  /** M4: weekly reports. Built on Mondays at the digest hour, for the week before. */
  weekly?: WeeklyStore | null;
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
  const work = options.work ?? null;
  const record = options.record ?? APPROVAL_RECORD;
  const now = options.now ?? Date.now;
  const hourUtc = options.digestHourUtc ?? 15;
  const idleMs = options.idleMs ?? 10 * 60_000;
  const lookbackMs = options.lookbackMs ?? 60 * 60_000;

  /**
   * The local model's pass over a session cleared in full: "A local model reads full transcripts on your
   * hardware and writes structured findings." It gets turns already scrubbed, and only CONV findings
   * anchored to those turns come back.
   */
  async function modelPass(trace: SessionTrace, clean: (text: string) => string): Promise<Finding[]> {
    if (!options.reviewer || trace.metadataOnly) return [];
    const turns: ReviewTurn[] = trace.events.flatMap((e) => (e.kind === "message" && e.role !== "system" && e.text ? [{ ref: e.ref, role: e.role, text: clean(e.text), at: e.at }] : []));
    if (!turns.length) return [];
    return fromModel(trace.sessionId, turns, await options.reviewer.review(turns), clean);
  }

  /** Reads one session into its partition's ledger, and reviews it if it has paused or ended. */
  async function take(trace: SessionTrace, into: Ledger = ledger, gate: ClassifyOptions = {}) {
    const clean = gate.clean ?? scrub;
    const findings = [...classify(trace, RULES, gate), ...(await modelPass(trace, clean))];
    const issues = new Map<string, LedgerIssue>();
    const changed: LedgerIssue[] = [];
    for (const c of cluster(findings)) {
      const merged = await into.merge(trace.ownerSub, c, new Date(now()));
      issues.set(c.signature, merged.issue);
      if (merged.change === "new" || merged.change === "reopened") changed.push(merged.issue);
    }

    const through = lastActivity(trace);
    if (through && !stillGoing(trace) && now() - Date.parse(through) >= idleMs && needsReview(findings) && !(await into.hasReview(trace.sessionId, new Date(through)))) {
      // A work title is the session's own words, so it goes through the same scrubber as its turns.
      const review = sessionReview({ sessionId: trace.sessionId, title: trace.title ? clean(trace.title) : null, through, findings, issues });
      if (review) await into.saveReview(trace.ownerSub, review);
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

    /** Reads every session active since the lookback into its partition's ledger. Returns how many. */
    async scan(): Promise<number> {
      const to = new Date(now() + 1);
      const from = new Date(to.getTime() - lookbackMs);
      let read = 0;
      for (const { sessionId } of await collector.active(from, to)) {
        const trace = await collector.trace(sessionId, new Date(now()));
        if (!trace) continue;
        await take(trace);
        read++;
      }
      if (work && !record.revoked) {
        for (const { sessionId } of await work.collector.active(from, to)) {
          const read_ = await work.collector.trace(sessionId, new Date(now()));
          if (!read_) continue;
          // The wall, per session: approved sessions in full with customer data scrubbed; the rest as metadata.
          await take(read_.trace, work.ledger, { clearance: clearFor(read_.trace, read_.scope), clean: work.clean });
          read++;
        }
      }
      return read;
    },

    /** M4: sends what's waiting to the Claude reviewer, if one is connected. Work goes only to the approved account. */
    async send(): Promise<number> {
      const sender = options.sender;
      if (!sender) return 0;
      let sent = 0;
      const at = () => new Date(now());
      for (const r of await ledger.unsentReviews()) {
        await sendReview(sender, { kind: "session", partition: "personal", text: r.text }, record);
        await ledger.markReviewSent(r.id, at());
        sent++;
      }
      if (work && !record.revoked) {
        for (const r of await work.ledger.unsentReviews()) {
          await sendReview(sender, { kind: "session", partition: "work", text: r.text }, record);
          await work.ledger.markReviewSent(r.id, at());
          sent++;
        }
      }
      for (const d of await db.select().from(monitorDigests).where(isNull(monitorDigests.sentAt)).limit(20)) {
        await sendReview(sender, { kind: "digest", partition: "personal", text: d.body }, record);
        await db.update(monitorDigests).set({ sentAt: at() }).where(eq(monitorDigests.id, d.id));
        sent++;
      }
      for (const w of (await options.weekly?.unsent()) ?? []) {
        if (w.partition === "work" && record.revoked) continue;
        await sendReview(sender, { kind: "weekly", partition: w.partition, text: w.text }, record);
        await options.weekly!.markSent(w.id, at());
        sent++;
      }
      return sent;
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

    /** One pass: the ledger catches up, the day's digests and Monday's weekly reports once due, then sending. */
    async sweep(): Promise<void> {
      await monitor.scan();
      const { day, to } = digestWindow(now(), hourUtc);
      const [done] = await db.select({ id: monitorDigests.id }).from(monitorDigests).where(eq(monitorDigests.day, day)).limit(1);
      if (!done) await monitor.buildDigests();
      // Weekly on Monday's digest hour: `to` is the latest digest hour passed, so this waits for Monday's.
      if (options.weekly && to.getUTCDay() === 1 && !(await options.weekly.has(reportWeek(to.getTime())))) await options.weekly.buildAll(to.getTime());
      await monitor.send();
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
