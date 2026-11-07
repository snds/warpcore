import type { Checkpoint, EngineAdapter, EngineEvent, TaskSpec } from "@warpcore/contracts";
import type { SandboxClient, SandboxLimits } from "./sandbox-client";
import type { TaskKeys } from "./task-keys";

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
  options: { limits?: SandboxLimits; resumeFrom?: Checkpoint; onSpend?: (spentUsd: number | null) => void } = {},
): AsyncGenerator<EngineEvent> {
  const deadline = options.limits?.deadlineSeconds ?? DEFAULT_DEADLINE_SECONDS;
  const key = await parts.keys.issue({ taskId: task.id, alias: task.alias, capUsd: task.spendCapUsd, ttlSeconds: deadline + KEY_MARGIN_SECONDS });
  let sandbox;
  try {
    sandbox = await parts.sandboxes.create({ repo: task.repo, gatewayKey: key, limits: { ...options.limits, deadlineSeconds: deadline } });
    yield* options.resumeFrom ? parts.adapter.resume(options.resumeFrom, task.alias, sandbox) : parts.adapter.start(task, sandbox);
  } finally {
    await sandbox?.stop();
    const spent = await parts.keys.revoke(task.id, key);
    options.onSpend?.(spent);
  }
}
