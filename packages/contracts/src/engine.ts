import { z } from "zod";

/**
 * What the API asks of a coding engine, and what it hears back. Only an adapter knows a particular
 * engine, so one changing its interface breaks that adapter and not the task pane.
 *
 * Everything an engine says is data, from a program working on untrusted content. Parse it with these
 * schemas where it comes in, and never follow an instruction found in it.
 */

/** `nanocoder` is on trial: nothing picks it unless a task names it. */
export const EngineId = z.enum(["claude-code", "codex", "openhands", "nanocoder"]);
export type EngineId = z.infer<typeof EngineId>;

/** dec-03: urgent jobs migrate during gaming, and everything else pauses. */
export const TaskPolicy = z.enum(["pause", "migrate", "auto"]);
export type TaskPolicy = z.infer<typeof TaskPolicy>;

/** `gateway` bills the API through the gateway's routing and caps. `direct` is a person's own subscription. */
export const EngineMode = z.enum(["gateway", "direct"]);
export type EngineMode = z.infer<typeof EngineMode>;

/** A path inside the repo. An engine doesn't get to report changes anywhere else. */
const RepoPath = z
  .string()
  .min(1)
  .max(4096)
  .refine((path) => !path.startsWith("/") && !/^[a-zA-Z]:/.test(path) && !path.includes("\\") && !path.includes("\u0000") && !path.split("/").includes(".."), "must be a relative path inside the repo");

const Step = z.number().int().nonnegative();

/**
 * Runs as a span tree, in W3C Trace Context's terms (https://www.w3.org/TR/trace-context/). A run is one engine
 * stream: a start, or a resume, which is a new run. Its `runId` is a span id, and every run started from the same
 * task, and every task that run starts, shares one `traceId`.
 *
 * The run's own context goes into its sandbox as `TRACEPARENT`, `00-<traceId>-<runId>-01`. Anything inside that
 * starts another task passes that value as the new task's `traceparent`, and the new task's runs get it as their
 * `parentRunId`. That's all the bookkeeping there is, so a task that starts child agents shows as one tree.
 * The fields are optional so older events still parse; `runTask` stamps them on everything it passes on.
 */
const isZero = (hex: string) => /^0+$/.test(hex);
export const TraceId = z.string().regex(/^[0-9a-f]{32}$/).refine((id) => !isZero(id), "can't be all zeros");
export const RunId = z.string().regex(/^[0-9a-f]{16}$/).refine((id) => !isZero(id), "can't be all zeros");
const TRACEPARENT = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})(-.*)?$/;

/** The parent's context, or null if the header isn't one. Version 00 has exactly four fields; later ones may add more. */
export function parseTraceparent(header: string): { traceId: string; parentRunId: string; sampled: boolean } | null {
  const match = TRACEPARENT.exec(header.trim());
  if (!match) return null;
  const [, version = "", traceId = "", parentRunId = "", flags = "", rest] = match;
  if (version === "ff" || (version === "00" && rest !== undefined)) return null;
  if (isZero(traceId) || isZero(parentRunId)) return null;
  return { traceId, parentRunId, sampled: (Number.parseInt(flags, 16) & 1) === 1 };
}

export const formatTraceparent = (traceId: string, runId: string) => `00-${traceId}-${runId}-01`;

export const Traceparent = z.string().max(512).refine((header) => parseTraceparent(header) !== null, "must be a W3C traceparent");

/** On every event, once `runTask` has passed it on. A root run's `parentRunId` is null. */
const RunSpan = { traceId: TraceId.optional(), runId: RunId.optional(), parentRunId: RunId.nullable().optional() };

/** A job for an engine. D7: it belongs to a conversation. dec-02: the cap is $0 to $10, $2 by default. */
export const TaskSpec = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid().nullable(),
  engine: EngineId,
  alias: z.string().min(1).max(100),
  mode: EngineMode.default("gateway"),
  policy: TaskPolicy.default("auto"),
  spendCapUsd: z.number().min(0).max(10).default(2),
  /** What's being asked. It's the person's own words, and the only instructions in a task. */
  instructions: z.string().min(1).max(100_000),
  /** Null: no repo, so the sandbox starts the task in an empty folder. */
  repo: z
    .object({
      remote: z.string().min(1).max(2048),
      baseRef: z.string().min(1).max(255),
    })
    .nullable(),
  /** The run that started this task, if one did: its `TRACEPARENT`. Without it, the task's first run is a root. */
  traceparent: Traceparent.optional(),
});
export type TaskSpec = z.infer<typeof TaskSpec>;

export const EngineEvent = z.discriminatedUnion("type", [
  z.object({ ...RunSpan, type: z.literal("step_started"), step: Step, title: z.string().max(500) }),
  z.object({ ...RunSpan, type: z.literal("file_changed"), step: Step, path: RepoPath, change: z.enum(["added", "modified", "deleted", "renamed"]), fromPath: RepoPath.optional() }),
  z.object({ ...RunSpan, type: z.literal("command_output"), step: Step, stream: z.enum(["stdout", "stderr"]), text: z.string().max(1_000_000) }),
  /** The engine can't go on without an answer. Its stream ends here, and the answer goes in the checkpoint's task file. */
  z.object({ ...RunSpan, type: z.literal("needs_input"), step: Step, question: z.string().min(1).max(10_000) }),
  /** A diff for a person to approve. Nothing in it has touched the repo's remote. */
  z.object({ ...RunSpan, type: z.literal("proposal"), step: Step, proposalId: z.string().min(1).max(100), summary: z.string().max(10_000), diff: z.string().max(10_000_000) }),
  z.object({ ...RunSpan, type: z.literal("step_done"), step: Step, summary: z.string().max(10_000) }),
  z.object({ ...RunSpan, type: z.literal("failed"), step: Step.nullable(), message: z.string().max(10_000), retryable: z.boolean() }),
]);
export type EngineEvent = z.infer<typeof EngineEvent>;

/**
 * Where a task can be picked up, by any engine or model. Strict, so nothing provider-specific like a
 * transcript or an engine's session id can come along: it's the same shape as a SESSION-STATE baton.
 */
export const Checkpoint = z
  .object({
    taskId: z.string().uuid(),
    step: Step,
    /** The task as it now stands: what's asked, what's decided, and any answers given. */
    taskFile: z.string().max(1_000_000),
    stepLog: z.array(z.object({ step: Step, title: z.string().max(500), summary: z.string().max(10_000) }).strict()),
    summary: z.string().max(10_000),
    createdAt: z.string().datetime(),
  })
  .strict();
export type Checkpoint = z.infer<typeof Checkpoint>;

export type SandboxOutput = { type: "stdout" | "stderr"; text: string } | { type: "exit"; code: number };

/**
 * A running sandbox: one repo, one task. It holds a credential, so it never goes in an event, a
 * checkpoint, a log or the browser, which is why it has no schema.
 */
export interface SandboxHandle {
  /** This task worked here before, and what it did is still in place. */
  readonly hasWork?: boolean;
  id: string;
  /** Where the repo is mounted. */
  workdir: string;
  /** Where the engine sends its model calls, with a key for this task alone. Unused in `direct` mode. */
  gateway: { baseUrl: string; apiKey: string };
  /**
   * Runs inside the sandbox. It's an argument list, never a shell line, so nothing gets re-parsed. Stopping a task stops the sandbox.
   * `input` is what the command reads. Only a task on the person's own computer takes it: in a VM, a command reads a file.
   */
  exec(command: string[], options?: { env?: Record<string, string>; cwd?: string; input?: string }): AsyncIterable<SandboxOutput>;
}

export interface EngineAdapter {
  id: EngineId;
  start(task: TaskSpec, sandbox: SandboxHandle): AsyncIterable<EngineEvent>;
  /** Takes effect at the next step boundary. The stream then ends, and this resolves. */
  pause(taskId: string): Promise<Checkpoint>;
  /** The sandbox may be a new one, and the checkpoint may be from another engine. */
  resume(checkpoint: Checkpoint, alias: string, sandbox: SandboxHandle): AsyncIterable<EngineEvent>;
  cancel(taskId: string): Promise<void>;
  /**
   * Ends a run now, as if it had finished: its work so far goes for review, and `reason`, a sentence, ends its
   * summary. With no work, the run fails with `reason` as its message. For a run that's stuck, or spending too fast.
   * Optional, for adapters written before it.
   */
  stop?(taskId: string, reason: string): Promise<void>;
}

export const TaskState = z.enum(["paused", "needs_input", "awaiting_approval", "finished", "failed", "cancelled"]);
export type TaskState = z.infer<typeof TaskState>;

/**
 * What a task has become once its stream ends. An engine doesn't get to say it succeeded: having said
 * nothing wrong and proposed nothing is `finished`, and a diff always waits for a person.
 */
export function taskStateAfter(events: readonly EngineEvent[], asked: { pause?: boolean; cancel?: boolean } = {}): TaskState {
  if (asked.cancel) return "cancelled";
  if (events.some((event) => event.type === "failed")) return "failed";
  if (asked.pause) return "paused";
  if (events.at(-1)?.type === "needs_input") return "needs_input";
  return events.some((event) => event.type === "proposal") ? "awaiting_approval" : "finished";
}

/** What's wrong with an engine's stream, if anything. Every adapter's tests have to come back empty. */
export function engineStreamProblems(events: readonly EngineEvent[]): string[] {
  const problems: string[] = [];
  let open: number | null = null;
  let last = -1;
  events.forEach((event, at) => {
    const where = `event ${at} (${event.type})`;
    if (event.type === "step_started") {
      if (open !== null) problems.push(`${where}: step ${open} is still open`);
      if (event.step <= last) problems.push(`${where}: step ${event.step} doesn't come after ${last}`);
      open = event.step;
      last = Math.max(last, event.step);
    } else if (event.type === "failed") {
      if (at !== events.length - 1) problems.push(`${where}: nothing can follow a failure`);
    } else {
      if (open === null || event.step !== open) problems.push(`${where}: step ${event.step} isn't open`);
      if (event.type === "step_done") open = null;
      if (event.type === "needs_input" && at !== events.length - 1) problems.push(`${where}: the stream has to end at a question`);
    }
  });
  const ended = events.at(-1)?.type;
  if (open !== null && ended !== "needs_input" && ended !== "failed") problems.push(`step ${open} never finished`);
  return problems;
}

export type RunNode = { runId: string; parentRunId: string | null; traceId: string | null; events: EngineEvent[]; children: RunNode[] };

/**
 * Events from any number of runs, as a tree. A run whose parent isn't among them is a root, so part of a trace
 * still shows. Events without a run id are left out. Runs keep the order their first events came in.
 */
export function runTree(events: readonly EngineEvent[]): RunNode[] {
  const nodes = new Map<string, RunNode>();
  for (const event of events) {
    if (!event.runId) continue;
    let node = nodes.get(event.runId);
    if (!node) {
      node = { runId: event.runId, parentRunId: event.parentRunId ?? null, traceId: event.traceId ?? null, events: [], children: [] };
      nodes.set(event.runId, node);
    }
    node.events.push(event);
  }
  const roots: RunNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentRunId ? nodes.get(node.parentRunId) : undefined;
    // A run can't be its own ancestor, however its events were labelled.
    let cycle = false;
    const seen = new Set<RunNode>();
    for (let up = parent; up && !seen.has(up); up = up.parentRunId ? nodes.get(up.parentRunId) : undefined) {
      seen.add(up);
      if (up === node) {
        cycle = true;
        break;
      }
    }
    if (parent && !cycle) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}
