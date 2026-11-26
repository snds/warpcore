import { useMemo } from "react";
import { isTaskEnded, type Session, type TaskView } from "@warpcore/contracts";
import { useConversation } from "../chat/conversation-state";
import { useAllTasks } from "../tasks/tasks-state";

/**
 * How many threads of a project are open: its tasks that haven't ended, and its conversations with
 * no task in them (Talk only). The project's own chat is never a thread. As the Threads tab's Open
 * chip counts them (./project-threads.tsx).
 */
export function openThreadCount(projectId: string, tasks: readonly TaskView[], chats: readonly Session[]): number {
  const own = tasks.filter((t) => t.projectId === projectId);
  const withTasks = new Set(own.map((t) => t.sessionId));
  const talk = chats.filter((c) => c.projectId === projectId && c.kind !== "project_chat" && !c.archivedAt && !withTasks.has(c.id));
  return own.filter((t) => !isTaskEnded(t.state)).length + talk.length;
}

/** The Threads tab's count for a project's chat (TH.5). Null for no project, and until the tasks are read. */
export function useProjectThreadCount(projectId: string | null): number | null {
  const { sessions } = useConversation();
  const { tasks } = useAllTasks();
  return useMemo(() => (projectId && tasks ? openThreadCount(projectId, tasks, sessions) : null), [projectId, sessions, tasks]);
}
