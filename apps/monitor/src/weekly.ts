import { DIGEST_CAP_CHARS } from "./digest";
import type { LedgerIssue } from "./ledger";
import { RULE_BY_CODE } from "./rules";
import type { Partition, RuleCode } from "./types";

/**
 * M4: velocity reporting and the weekly report. The plan: "a daily digest and a weekly velocity
 * report"; batch items go in the "Weekly report only"; "velocity dropping two weeks running" goes in
 * the next review; and "The weekly report lists open fixes by age, so nothing sits quietly."
 */

/** The Monday a moment falls in, UTC, as `YYYY-MM-DD`. Weeks start on Monday. */
export function weekOf(iso: string): string {
  const d = new Date(iso);
  const day = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10);
}

/** The `count` weeks ending with the one `iso` falls in, oldest first. */
export function weeksEnding(iso: string, count: number): string[] {
  const last = Date.parse(`${weekOf(iso)}T00:00:00.000Z`);
  return Array.from({ length: count }, (_, i) => new Date(last - (count - 1 - i) * 7 * 86_400_000).toISOString().slice(0, 10));
}

export type TaskRecord = { sessionId: string | null; state: string; createdAt: string; endedAt: string | null };
export type WeekStats = { week: string; tasksDone: number; tasksFailed: number; sessions: number; medianTaskMinutes: number | null; reworkSessions: number };

const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/**
 * Each week's numbers. Velocity is finished tasks: a task counts in the week it ended. Metadata only,
 * so it's the same for work sessions the approval record doesn't cover.
 */
export function weeklyStats(input: { weeks: string[]; tasks: TaskRecord[]; sessions: { id: string; activeAt: string }[]; reworkSessionIds: { sessionId: string; at: string }[] }): WeekStats[] {
  return input.weeks.map((week) => {
    const ended = input.tasks.filter((t) => t.endedAt && weekOf(t.endedAt) === week);
    const done = ended.filter((t) => t.state === "done");
    return {
      week,
      tasksDone: done.length,
      tasksFailed: ended.filter((t) => t.state === "failed").length,
      sessions: new Set(input.sessions.filter((s) => weekOf(s.activeAt) === week).map((s) => s.id)).size,
      medianTaskMinutes: median(done.map((t) => Math.max(0, Date.parse(t.endedAt!) - Date.parse(t.createdAt)) / 60_000)),
      reworkSessions: new Set(input.reworkSessionIds.filter((r) => weekOf(r.at) === week).map((r) => r.sessionId)).size,
    };
  });
}

/** VEL-001: finished tasks fell two weeks running, against weeks that had some. */
export function velocityDropping(stats: WeekStats[]): boolean {
  if (stats.length < 3) return false;
  const [a, b, c] = stats.slice(-3).map((s) => s.tasksDone) as [number, number, number];
  return a > 0 && b < a && c < b;
}

const ageDays = (from: string, now: number) => Math.max(0, Math.floor((now - Date.parse(from)) / 86_400_000));
const title = (code: RuleCode) => RULE_BY_CODE.get(code)?.title ?? code;

/**
 * Codes open in both partitions' ledgers: "A finding like 'agents skip the same harness gate at work and
 * at home' can appear in both ledgers. The underlying transcripts stay put." Codes only, nothing else.
 */
export function crossPartition(personal: Pick<LedgerIssue, "code" | "status">[], work: Pick<LedgerIssue, "code" | "status">[]): RuleCode[] {
  const open = (issues: Pick<LedgerIssue, "code" | "status">[]) => new Set(issues.filter((i) => i.status === "open").map((i) => i.code));
  const w = open(work);
  return [...open(personal)].filter((code) => w.has(code)).sort();
}

export type WeeklyReport = { week: string; partition: Partition; text: string; velocityDropping: boolean; openFixes: number };

/** The weekly report for one partition: velocity, open fixes by age, this week's batch items, and shared patterns. */
export function weeklyReport(input: { partition: Partition; stats: WeekStats[]; open: LedgerIssue[]; crossPartition: RuleCode[]; now: number }): WeeklyReport {
  const week = input.stats.at(-1)?.week ?? weekOf(new Date(input.now).toISOString());
  const dropping = velocityDropping(input.stats);
  const lines = [
    `# Weekly report · ${input.partition} · week of ${week}`,
    "",
    "Summaries and IDs only. Pull turns by ref with the monitor's fetch tool.",
    "",
    "## Velocity",
    "| Week | Done | Failed | Sessions | Median task | Rework |",
    "|---|---|---|---|---|---|",
    ...input.stats.map((s) => `| ${s.week} | ${s.tasksDone} | ${s.tasksFailed} | ${s.sessions} | ${s.medianTaskMinutes === null ? "–" : `${Math.round(s.medianTaskMinutes)} min`} | ${s.reworkSessions} |`),
    ...(dropping ? ["", "**VEL-001** Velocity dropping: finished tasks fell two weeks running. Next review."] : []),
  ];
  const fixes = [...input.open].sort((a, b) => Date.parse(a.firstSeen) - Date.parse(b.firstSeen));
  lines.push("", `## Open fixes by age (${fixes.length})`);
  if (!fixes.length) lines.push("None.");
  const batch = input.open.filter((i) => i.severity === "batch" && i.lastSeen >= `${week}T00:00:00.000Z`);
  const shared = input.crossPartition.length ? ["", "## In both partitions", ...input.crossPartition.map((code) => `- \`${code}\` ${title(code)}`)] : [];
  const tail = [...(batch.length ? ["", `## Batch this week (${batch.length})`, ...batch.map((i) => `- **${i.id}** \`${i.code}\` ${i.title} · ×${i.count}`)] : []), ...shared];
  let shown = 0;
  for (const issue of fixes) {
    const line = `- **${issue.id}** \`${issue.code}\` ${issue.title} · ${ageDays(issue.firstSeen, input.now)} days · ${issue.severity.replace("_", " ")} · ${issue.sessions} sessions`;
    if (lines.join("\n").length + line.length + tail.join("\n").length > DIGEST_CAP_CHARS) {
      lines.push(`+${fixes.length - shown} more in the ledger.`);
      break;
    }
    lines.push(line);
    shown++;
  }
  const text = [...lines, ...tail].join("\n").slice(0, DIGEST_CAP_CHARS);
  return { week, partition: input.partition, text, velocityDropping: dropping, openFixes: fixes.length };
}
