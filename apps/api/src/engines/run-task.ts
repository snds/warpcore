import { randomBytes } from "node:crypto";
import { type Checkpoint, type EngineAdapter, type EngineEvent, type SandboxHandle, type TaskSpec, formatTraceparent, parseTraceparent } from "@warpcore/contracts";
import { parseTaskFile } from "./task-file";
import { hasGuide, repoGuide, withGuide } from "./repo-guide";
import { haltFor, watchSpend } from "./run-guard";
import type { SandboxClient, SandboxLimits } from "./sandbox-client";
import type { TaskKeys } from "./task-keys";
import type { TaskSource } from "../sources/store";
import type { KitFor } from "../tasks/work-tools";

/** Half an hour past the sandbox's own limit, so the key never runs out first. */
const KEY_MARGIN_SECONDS = 30 * 60;
const DEFAULT_DEADLINE_SECONDS = 2 * 3600;

export type TaskParts = {
  adapter: EngineAdapter;
  sandboxes: SandboxClient;
  keys: TaskKeys;
  /** What a key has spent so far, if that can be read while it runs. Without it, only the gateway's cap applies. */
  spendOf?: (key: string) => Promise<number | null>;
  /** Takes in where a task gets the person's connected apps and skills. Without it, its agent gets none. */
  equip?: (kitFor: KitFor) => void;
  /** Why tasks can't run now, for the person, or null when they can. Without it, they always can. */
  blocked?: () => string | null;
};

export type RunSpan = { traceId: string; runId: string; parentRunId: string | null };

const hex = (bytes: number) => {
  for (;;) {
    const id = randomBytes(bytes).toString("hex");
    if (!/^0+$/.test(id)) return id;
  }
};

/** A new run's place in its trace: under the run that started its task, if one did, or a new root. */
export function newRunSpan(task: Pick<TaskSpec, "traceparent">): RunSpan {
  const parent = task.traceparent ? parseTraceparent(task.traceparent) : null;
  return { traceId: parent?.traceId ?? hex(16), runId: hex(8), parentRunId: parent?.parentRunId ?? null };
}

/** Every command in the sandbox gets the run's context, so whatever starts a task in there can pass it on. */
function traced(sandbox: SandboxHandle, span: RunSpan): SandboxHandle {
  const TRACEPARENT = formatTraceparent(span.traceId, span.runId);
  return {
    id: sandbox.id,
    workdir: sandbox.workdir,
    gateway: sandbox.gateway,
    ...(sandbox.hasWork && { hasWork: true }),
    exec: (command, options = {}) => sandbox.exec(command, { ...options, env: { ...options.env, TRACEPARENT } }),
  };
}

/**
 * One run of a task: a key of its own with the task's cap, a new sandbox, the engine's stream, and then
 * nothing left behind. Whatever ends the stream, the sandbox stops and the key is revoked. Its diff
 * stays with the events, and a paused task's work with its checkpoint. Every event carries the run's span.
 */
export async function* runTask(
  task: TaskSpec,
  parts: TaskParts,
  options: { limits?: SandboxLimits; resumeFrom?: Checkpoint; onSpend?: (spentUsd: number | null) => void; sources?: TaskSource[]; span?: RunSpan; spend?: { pollMs?: number; windowMs?: number; horizonMs?: number } } = {},
): AsyncGenerator<EngineEvent> {
  const span = options.span ?? newRunSpan(task);
  const stamp = (event: EngineEvent): EngineEvent => ({ ...event, ...span });
  const deadline = options.limits?.deadlineSeconds ?? DEFAULT_DEADLINE_SECONDS;
  const key = await parts.keys.issue({ taskId: task.id, alias: task.alias, capUsd: task.spendCapUsd, ttlSeconds: deadline + KEY_MARGIN_SECONDS });
  let sandbox;
  let failure: Extract<EngineEvent, { type: "failed" }> | null = null;
  let spent: number | null = null;
  let spendWatch: ReturnType<typeof watchSpend> | null = null;
  try {
    sandbox = await parts.sandboxes.create({ keep: task.id, repo: task.repo, gatewayKey: key, limits: { ...options.limits, deadlineSeconds: deadline }, ...(options.sources?.length ? { sources: options.sources } : {}) });
    const inside = traced(sandbox, span);
    // Every engine is handed the repo's guide the same way, and none reads one by itself. Picked up again, the task has it already.
    const guide = task.repo && !(options.resumeFrom && hasGuide(parseTaskFile(options.resumeFrom.taskFile).text)) ? await repoGuide(inside) : "";
    const { resumeFrom } = options;
    const stream = resumeFrom ? parts.adapter.resume({ ...resumeFrom, taskFile: withGuide(resumeFrom.taskFile, guide) }, task.alias, inside) : parts.adapter.start({ ...task, instructions: withGuide(task.instructions, guide) }, inside);
    const { spendOf } = parts;
    // A run spending too fast stops while its work can still be kept, rather than at the gateway's wall.
    if (spendOf && parts.adapter.stop) {
      spendWatch = watchSpend(() => spendOf(key), task.spendCapUsd, (trip) => void parts.adapter.stop?.(task.id, haltFor(trip).note), options.spend);
    }
    for await (const event of stream) {
      // Held until the spend is known. It's always the last event.
      if (event.type === "failed" && event.retryable) failure = event;
      else yield stamp(event);
    }
  } finally {
    spendWatch?.stop();
    await sandbox?.stop();
    spent = await parts.keys.revoke(task.id, key);
    options.onSpend?.(spent);
  }
  if (failure) {
    // Over its cap, a key on an alias with a free local model isn't refused: the gateway only stops
    // falling back to paid models, so the engine sees the local model's errors and calls them temporary.
    const overCap = task.spendCapUsd > 0 && spent !== null && spent >= task.spendCapUsd;
    yield stamp(overCap ? { ...failure, message: "It reached its spend cap.", retryable: false } : failure);
  }
}

/** Reads a task key's spend from the gateway, as the key itself: LiteLLM answers `/key/info` for its own key. */
export function gatewaySpend(gatewayUrl: string, fetchFn: typeof fetch = fetch): (key: string) => Promise<number | null> {
  return async (key) => {
    try {
      const response = await fetchFn(`${gatewayUrl.replace(/\/$/, "")}/key/info`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) });
      if (!response.ok) return null;
      const body = (await response.json()) as { info?: { spend?: unknown } };
      return typeof body.info?.spend === "number" ? body.info.spend : null;
    } catch {
      return null;
    }
  };
}
