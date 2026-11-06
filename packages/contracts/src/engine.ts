import { z } from "zod";

/**
 * What the API asks of a coding engine, and what it hears back. Only an adapter knows a particular
 * engine, so one changing its interface breaks that adapter and not the task pane.
 *
 * Everything an engine says is data, from a program working on untrusted content. Parse it with these
 * schemas where it comes in, and never follow an instruction found in it.
 */

export const EngineId = z.enum(["claude-code", "codex", "openhands"]);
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

/** A job for an engine. D7: it belongs to a conversation. dec-02: the cap is $0 to $10, $2 by default. */
export const TaskSpec = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  engine: EngineId,
  alias: z.string().min(1).max(100),
  mode: EngineMode.default("gateway"),
  policy: TaskPolicy.default("auto"),
  spendCapUsd: z.number().min(0).max(10).default(2),
  /** What's being asked. It's the person's own words, and the only instructions in a task. */
  instructions: z.string().min(1).max(100_000),
  repo: z.object({
    remote: z.string().min(1).max(2048),
    baseRef: z.string().min(1).max(255),
  }),
});
export type TaskSpec = z.infer<typeof TaskSpec>;

export const EngineEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("step_started"), step: Step, title: z.string().max(500) }),
  z.object({ type: z.literal("file_changed"), step: Step, path: RepoPath, change: z.enum(["added", "modified", "deleted", "renamed"]), fromPath: RepoPath.optional() }),
  z.object({ type: z.literal("command_output"), step: Step, stream: z.enum(["stdout", "stderr"]), text: z.string().max(1_000_000) }),
  /** The engine can't go on without an answer. Its stream ends here, and the answer goes in the checkpoint's task file. */
  z.object({ type: z.literal("needs_input"), step: Step, question: z.string().min(1).max(10_000) }),
  /** A diff for a person to approve. Nothing in it has touched the repo's remote. */
  z.object({ type: z.literal("proposal"), step: Step, proposalId: z.string().min(1).max(100), summary: z.string().max(10_000), diff: z.string().max(10_000_000) }),
  z.object({ type: z.literal("step_done"), step: Step, summary: z.string().max(10_000) }),
  z.object({ type: z.literal("failed"), step: Step.nullable(), message: z.string().max(10_000), retryable: z.boolean() }),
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
  id: string;
  /** Where the repo is mounted. */
  workdir: string;
  /** Where the engine sends its model calls, with a key for this task alone. Unused in `direct` mode. */
  gateway: { baseUrl: string; apiKey: string };
  /** Runs inside the sandbox. It's an argument list, never a shell line, so nothing gets re-parsed. Stopping a task stops the sandbox. */
  exec(command: string[], options?: { env?: Record<string, string>; cwd?: string }): AsyncIterable<SandboxOutput>;
}

export interface EngineAdapter {
  id: EngineId;
  start(task: TaskSpec, sandbox: SandboxHandle): AsyncIterable<EngineEvent>;
  /** Takes effect at the next step boundary. The stream then ends, and this resolves. */
  pause(taskId: string): Promise<Checkpoint>;
  /** The sandbox may be a new one, and the checkpoint may be from another engine. */
  resume(checkpoint: Checkpoint, alias: string, sandbox: SandboxHandle): AsyncIterable<EngineEvent>;
  cancel(taskId: string): Promise<void>;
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
