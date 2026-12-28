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
/** A task made but never started doesn't count as going: it waits on the Board for its Start. */
const ENDED: readonly string[] = ["done", "stopped", "failed"];

/** An address with nothing in it that two spellings of one repo differ by. */
export const githubName = (remote: string) => remote.trim().toLowerCase().replace(/\/$/, "").replace(/\.git$/, "");

export const STILL_GOING = "Its last run hasn't ended yet, so this run was skipped.";

export function scheduledTaskRunner(parts: { sessions: SessionStore; store: TaskStore; runner: TaskRunner; taskCap?: () => Promise<number | null>; /** Told before a task starts that it's a scheduled one, for its budget. */ note?: (taskId: string) => void; lastTaskId?: (automationId: string) => Promise<string | null>; /** The branch a repo's work starts from, when something here knows it. */ branchOf?: (ownerSub: string, remote: string) => Promise<string | null> }): NonNullable<AutomationRuntime["task"]> {
  return async (row: AutomationRow): Promise<RunResult> => {
    // It never overlaps itself: while the task its last run started is still open, this one is skipped.
    const last = parts.lastTaskId ? await parts.lastTaskId(row.id) : null;
    const open = last ? await parts.store.load(last) : null;
    if (open && open.state !== "planned" && !ENDED.includes(open.state)) return { outcome: "skipped", message: STILL_GOING, seen: true };
    const instructions = row.instructions || row.title;
    const branch = row.repoRemote && parts.branchOf ? await parts.branchOf(row.ownerSub, row.repoRemote).catch(() => null) : null;
    const request = CreateTaskRequest.safeParse({
      instructions,
      repo: row.repoRemote ? { remote: row.repoRemote, ...(branch && { baseRef: branch }) } : null,
      ...(row.spendCapUsd !== null ? { spendCapUsd: Number(row.spendCapUsd) } : {}),
    });
    if (!request.success) return { outcome: "failed", message: "Its repo can't be used: it must be an https address outside this server." };
    const cap = parts.taskCap ? await parts.taskCap().catch(() => null) : null;
    if (cap !== null) request.data.spendCapUsd = Math.min(request.data.spendCapUsd, cap);

    const session = await parts.sessions.create(row.ownerSub, { title: row.title, partition: "personal" });
    if (row.projectId) await parts.sessions.update(row.ownerSub, session.id, { projectId: row.projectId }).catch(() => null);
    const task = await parts.store.create(row.ownerSub, session.id, request.data);
    if (!task) return { outcome: "failed", message: "The work couldn't be started.", sessionId: session.id };
    parts.note?.(task.id);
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
