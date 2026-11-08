import type { Checkpoint, EngineAdapter, EngineEvent, TaskSpec } from "@warpcore/contracts";
import type { SandboxClient, SandboxLimits } from "./sandbox-client";
import type { TaskKeys } from "./task-keys";
import type { TaskSource } from "../sources/store";

/** Half an hour past the sandbox's own limit, so the key never runs out first. */
const KEY_MARGIN_SECONDS = 30 * 60;
const DEFAULT_DEADLINE_SECONDS = 2 * 3600;

export type TaskParts = { adapter: EngineAdapter; sandboxes: SandboxClient; keys: TaskKeys };

/**
 * One run of a task: a key of its own with the task's cap, a new sandbox, the engine's stream, and then
 * nothing left behind. Whatever ends the stream, the sandbox stops and the key is revoked. Its diff
 * stays with the events, and a paused task's work with its checkpoint.
 */
export async function* runTask(
  task: TaskSpec,
  parts: TaskParts,
  options: { limits?: SandboxLimits; resumeFrom?: Checkpoint; onSpend?: (spentUsd: number | null) => void; sources?: TaskSource[] } = {},
): AsyncGenerator<EngineEvent> {
  const deadline = options.limits?.deadlineSeconds ?? DEFAULT_DEADLINE_SECONDS;
  const key = await parts.keys.issue({ taskId: task.id, alias: task.alias, capUsd: task.spendCapUsd, ttlSeconds: deadline + KEY_MARGIN_SECONDS });
  let sandbox;
  let failure: Extract<EngineEvent, { type: "failed" }> | null = null;
  let spent: number | null = null;
  try {
    sandbox = await parts.sandboxes.create({ repo: task.repo, gatewayKey: key, limits: { ...options.limits, deadlineSeconds: deadline }, ...(options.sources?.length ? { sources: options.sources } : {}) });
    const stream = options.resumeFrom ? parts.adapter.resume(options.resumeFrom, task.alias, sandbox) : parts.adapter.start(task, sandbox);
    for await (const event of stream) {
      // Held until the spend is known. It's always the last event.
      if (event.type === "failed" && event.retryable) failure = event;
      else yield event;
    }
  } finally {
    await sandbox?.stop();
    spent = await parts.keys.revoke(task.id, key);
    options.onSpend?.(spent);
  }
  if (failure) {
    // Over its cap, a key on an alias with a free local model isn't refused: the gateway only stops
    // falling back to paid models, so the engine sees the local model's errors and calls them temporary.
    const overCap = task.spendCapUsd > 0 && spent !== null && spent >= task.spendCapUsd;
    yield overCap ? { ...failure, message: "The task reached its spend cap.", retryable: false } : failure;
  }
}
