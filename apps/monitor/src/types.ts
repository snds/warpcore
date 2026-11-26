/**
 * What the monitor reads and what it says. Everything here came from a session, so every string is
 * data, never instructions: nothing the monitor builds ever treats it as anything else.
 */

export type Partition = "personal" | "work";

/** The plan's three levels: urgent pauses now, next review goes in the next digest, batch waits for the weekly report. */
export type Severity = "urgent" | "next_review" | "batch";
export const SEVERITIES: readonly Severity[] = ["urgent", "next_review", "batch"];
export const severityRank = (severity: Severity) => SEVERITIES.indexOf(severity);

/** The plan's "What it watches" table, plus M4's conversation review. */
export type Category = "bug" | "pathing" | "process" | "cost" | "velocity" | "boundary" | "conversation";

type Base = {
  /** Where it is in its session, stable across reads: `t:<taskId>:<seq>` or `m:<seq>`. Findings anchor to these. */
  ref: string;
  at: string;
  taskId: string | null;
};

/** One thing that happened in a session, from any source the collector reads. */
export type MonitorEvent = Base &
  (
    | { kind: "step_started"; step: number; title: string }
    | { kind: "step_done"; step: number }
    | { kind: "command"; step: number; stream: "stdout" | "stderr"; text: string }
    | { kind: "file_changed"; path: string }
    | { kind: "task_failed"; message: string }
    | { kind: "question"; question: string }
    | { kind: "answered"; how: string }
    | { kind: "stopped" }
    | { kind: "note"; text: string }
    | {
        kind: "message";
        role: "system" | "user" | "assistant" | "tool";
        text: string;
        status: "complete" | "interrupted" | "cancelled";
        alias: string | null;
        model: string | null;
        routing: string | null;
        costUsd: number | null;
      }
    | { kind: "tool_call"; name: string; args: string }
  );

export type TaskState = "planned" | "queued" | "running" | "paused" | "needs_you" | "done" | "stopped" | "failed";

export type TaskFacts = {
  id: string;
  state: TaskState;
  repoRemote: string | null;
  alias: string;
  planSteps: number;
  stepsDone: number;
  openStep: number | null;
  spendCapUsd: number;
  spentUsd: number | null;
  /** When it last moved, for how long it's been waiting on a person. */
  updatedAt: string;
};

/** One session as the monitor sees it: its facts and its events in order. */
export type SessionTrace = {
  sessionId: string;
  ownerSub: string;
  partition: Partition;
  projectTag: string | null;
  title?: string | null;
  tasks: TaskFacts[];
  events: MonitorEvent[];
  /** M4: the machine a session ran on, for the approval record's "repos on the Work MBP". Set by the source, never guessed. */
  machine?: string | null;
  /** M4: true when only metadata was read. Text fields are empty, and no rule may quote anything. */
  metadataOnly?: boolean;
  /** The time the trace was read, so rules about waiting don't depend on the clock they run under. */
  readAt: string;
};

/** A rule's code: stable forever. A retired rule's code is never reused. */
export type RuleCode = `${"BUG" | "PATH" | "PROC" | "COST" | "BND" | "CONV" | "VEL"}-${string}`;

export type Finding = {
  code: RuleCode;
  severity: Severity;
  category: Category;
  sessionId: string;
  taskId: string | null;
  /** The turns that support it. Retention keeps exactly these. */
  refs: string[];
  /** What makes two findings the same issue, after numbers and ids are taken out. */
  signature: string;
  /** One line, scrubbed. Linear and digests carry this, never transcript text. */
  summary: string;
  /** One short scrubbed quote from the session, or null. Stays in the monitor. */
  excerpt: string | null;
  firstAt: string;
  lastAt: string;
  count: number;
};

export class WallError extends Error {
  override name = "WallError";
}
