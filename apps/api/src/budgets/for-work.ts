import type { Session } from "@warpcore/contracts";
import type { Line } from "../local/tasks/agents";
import type { SessionStore } from "../sessions/store";
import type { TaskStore } from "../tasks/store";
import type { BudgetService } from "./service";

export const STOPPED = "Its budget has stopped. Send a message in the chat to go on with another one.";

/**
 * Who does a run in a repo, asked as it starts. A chat is stopped before its work begins; this holds for the rest: a
 * budget that ran out while the run waited its turn, a scheduled task, and what was said while an agent worked.
 */
export function agentsForWork({ budgets, tasks, sessions, order }: { budgets: Pick<BudgetService, "choose" | "noted" | "allow">; tasks: Pick<TaskStore, "load">; sessions: Pick<SessionStore, "get">; order: (alias: string) => string[] }) {
  return async (alias: string, taskId: string): Promise<Line> => {
    const row = await tasks.load(taskId);
    if (!row) return order(alias);
    const session: Session | null = row.sessionId ? ((await sessions.get(row.ownerSub, row.sessionId)) ?? null) : null;
    const { use, picked } = budgets.noted(taskId);
    const choice = await budgets.choose(row.ownerSub, { alias, use, projectId: session?.projectId ?? row.projectId, picked: picked ?? session?.budgetId ?? null, repo: true });
    budgets.allow(taskId, choice && "agents" in choice ? choice.pastPlan : []);
    if (!choice) return order(alias);
    return "paused" in choice ? { stopped: STOPPED } : { agents: choice.agents };
  };
}
