import { CreateTaskRequest } from "@warpcore/contracts";
import type { SessionStore } from "../sessions/store";
import { TaskConflict, type TaskRunner } from "../tasks/runner";
import type { TaskStore } from "../tasks/store";
import type { AutomationRuntime, RunResult } from "./scheduler";
import type { AutomationRow } from "./store";

/**
 * A scheduled task (TH.6): each run makes a chat for it (in its project, if it has one) and starts a task there, with
 * the automation's repo and cap, through the same contract and the same per-task cap as New task. The run links to
 * both, and the task shows on the Board like any other. Only approved automations reach here (see `runAutomation`).
 */
export function scheduledTaskRunner(parts: { sessions: SessionStore; store: TaskStore; runner: TaskRunner; taskCap?: () => Promise<number | null> }): NonNullable<AutomationRuntime["task"]> {
  return async (row: AutomationRow): Promise<RunResult> => {
    const instructions = row.instructions || row.title;
    const request = CreateTaskRequest.safeParse({
      instructions,
      repo: row.repoRemote ? { remote: row.repoRemote } : null,
      ...(row.spendCapUsd !== null ? { spendCapUsd: Number(row.spendCapUsd) } : {}),
    });
    if (!request.success) return { outcome: "failed", message: "Its repo can't be used: it must be an https address outside this server." };
    const cap = parts.taskCap ? await parts.taskCap().catch(() => null) : null;
    if (cap !== null) request.data.spendCapUsd = Math.min(request.data.spendCapUsd, cap);

    const session = await parts.sessions.create(row.ownerSub, { title: row.title, partition: "personal" });
    if (row.projectId) await parts.sessions.update(row.ownerSub, session.id, { projectId: row.projectId }).catch(() => null);
    const task = await parts.store.create(row.ownerSub, session.id, request.data);
    if (!task) return { outcome: "failed", message: "The task couldn't be made.", sessionId: session.id };
    try {
      await parts.runner.start(task.id);
    } catch (error) {
      // Made but not started (Warpcore is updating, say): it waits on the Board for a Start.
      const reason = error instanceof TaskConflict ? error.message : "It couldn't start.";
      return { outcome: "failed", message: `Made, not started: ${reason}`, sessionId: session.id, taskId: task.id };
    }
    return { outcome: "started", message: instructions, sessionId: session.id, taskId: task.id };
  };
}
