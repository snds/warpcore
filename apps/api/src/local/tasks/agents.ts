import type { Checkpoint, EngineAdapter, EngineEvent, SandboxHandle, TaskSpec } from "@warpcore/contracts";

export type Worker = {
  adapter: EngineAdapter;
  /** Why it can't work in this copy of the repo, in words for the person, or null when it can. */
  blocked: (sandbox: SandboxHandle) => Promise<string | null>;
  /** Each answer costs money, where a plan's doesn't. */
  pays?: boolean;
};

export const NO_AGENT = "To work in a repo, connect Claude Code, ChatGPT, GitHub Copilot, Grok Build or OpenRouter in Settings, under Providers.";

export const TRAINS = "OpenRouter's free models may train on what they read, so they can't work in a repo. Choose its paid plan in Settings, under Providers.";

/** Who's asked, first to last. `agents`: a budget's, so the ones that cost money are the person's choice too. `stopped`: nobody, and why. */
export type Line = string[] | { agents: string[] } | { stopped: string };

/**
 * Several agents behind the one engine a task runs on. The first in the person's order that can work here does, and
 * a run goes on with whoever is first when it does: what it carries over is words and a diff, which any of them reads.
 * One that costs money never steps in for a plan that can't: that's for the person to choose.
 */
export function createWorkers(workers: Record<string, Worker>, order: (alias: string, taskId: string) => Line | Promise<Line>): EngineAdapter {
  const running = new Map<string, EngineAdapter>();

  async function* first(taskId: string, alias: string, sandbox: SandboxHandle, begin: (adapter: EngineAdapter) => AsyncIterable<EngineEvent>): AsyncGenerator<EngineEvent> {
    let why: string | null = null;
    const line = await order(alias, taskId);
    if ("stopped" in line) {
      yield { type: "failed", step: null, message: line.stopped, retryable: false };
      return;
    }
    const chosen = "agents" in line;
    for (const id of chosen ? line.agents : line) {
      const worker = workers[id];
      if (!worker || (worker.pays && why !== null && !chosen)) continue;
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
