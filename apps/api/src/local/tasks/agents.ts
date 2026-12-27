import type { Checkpoint, EngineAdapter, EngineEvent, SandboxHandle, TaskSpec } from "@warpcore/contracts";

export type Worker = {
  adapter: EngineAdapter;
  /** Why it can't work in this copy of the repo, in words for the person, or null when it can. */
  blocked: (sandbox: SandboxHandle) => Promise<string | null>;
};

export const NO_AGENT = "To work in a repo, sign in to Claude Code or ChatGPT in Settings, under Providers.";

/**
 * Several agents behind the one engine a task runs on. The first in the person's order that can work here does, and
 * a run goes on with whoever is first when it does: what it carries over is words and a diff, which any of them reads.
 */
export function createWorkers(workers: Record<string, Worker>, order: (alias: string) => string[]): EngineAdapter {
  const running = new Map<string, EngineAdapter>();

  async function* first(taskId: string, alias: string, sandbox: SandboxHandle, begin: (adapter: EngineAdapter) => AsyncIterable<EngineEvent>): AsyncGenerator<EngineEvent> {
    let why: string | null = null;
    for (const id of order(alias)) {
      const worker = workers[id];
      if (!worker) continue;
      const blocked = await worker.blocked(sandbox);
      if (blocked === null) {
        running.set(taskId, worker.adapter);
        yield* begin(worker.adapter);
        return;
      }
      why ??= blocked;
    }
    yield { type: "failed", step: null, message: why ?? NO_AGENT, retryable: false };
  }

  return {
    id: "claude-code",
    start: (task: TaskSpec, sandbox: SandboxHandle) => first(task.id, task.alias, sandbox, (it) => it.start(task, sandbox)),
    resume: (checkpoint: Checkpoint, alias: string, sandbox: SandboxHandle) => first(checkpoint.taskId, alias, sandbox, (it) => it.resume(checkpoint, alias, sandbox)),
    async pause(taskId) {
      const it = running.get(taskId);
      if (!it) throw new Error("that task isn't running");
      return it.pause(taskId);
    },
    async stop(taskId, reason) {
      await running.get(taskId)?.stop?.(taskId, reason);
    },
    async cancel(taskId) {
      await running.get(taskId)?.cancel(taskId);
      running.delete(taskId);
    },
  };
}
