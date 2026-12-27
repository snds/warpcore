import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Doc, TaskView } from "@warpcore/contracts";
import { useSessionTasks } from "../../tasks/tasks-state";
import { api } from "../api";
import { tasksNeedingDiff } from "./state";

/** This chat's tasks, read once for the panel and the message stream together. */
export type ChatTasks = {
  tasks: TaskView[] | null;
  /** Why tasks can't run here, or null when they can. */
  blocked: string | null;
  failed: boolean;
  reload: () => void;
  put: (task: TaskView) => void;
};

const NONE: ChatTasks = { tasks: [], blocked: null, failed: false, reload: () => {}, put: () => {} };
const LOADING: ChatTasks = { tasks: null, blocked: null, failed: false, reload: () => {}, put: () => {} };
const ChatTasksContext = createContext<ChatTasks>(NONE);

/** Reads one chat's tasks (lane A's `useSessionTasks`, polled faster while one runs) and hands them up. */
function SessionTasks({ sessionId, onRead }: { sessionId: string; onRead: (value: ChatTasks) => void }) {
  const { tasks, blocked, failed, reload, put } = useSessionTasks(sessionId);
  useEffect(() => {
    onRead({ tasks, blocked, failed, reload, put });
  }, [blocked, failed, onRead, put, reload, tasks]);
  return null;
}

/**
 * Holds the tasks of the chat that's open; with no chat, there are none. The reader sits beside the
 * children, not around them, so changing chat never rebuilds the conversation.
 */
export function ChatTasksProvider({ sessionId, children }: { sessionId: string | null; children: ReactNode }) {
  const [read, setRead] = useState<{ for: string; value: ChatTasks } | null>(null);
  const onRead = useCallback(
    (value: ChatTasks) => {
      if (sessionId) setRead({ for: sessionId, value });
    },
    [sessionId],
  );
  const value = sessionId === null ? NONE : read?.for === sessionId ? read.value : LOADING;
  return (
    <ChatTasksContext.Provider value={value}>
      {sessionId && <SessionTasks key={sessionId} sessionId={sessionId} onRead={onRead} />}
      {children}
    </ChatTasksContext.Provider>
  );
}

export const useChatTasks = () => useContext(ChatTasksContext);

/**
 * This chat's canvases and notes, for the Artifacts count. Read again when `version` changes (a tab
 * was chosen, a doc opened or closed), so a doc made in the panel is counted. Null until known, and
 * on a failed read: the count then says nothing rather than something wrong.
 */
export function useChatDocs(sessionId: string | null, version: unknown): Doc[] | null {
  const [docs, setDocs] = useState<{ for: string; docs: Doc[] | null } | null>(null);
  useEffect(() => {
    if (!sessionId) return;
    let current = true;
    api.docs(sessionId).then(
      (list) => current && setDocs({ for: sessionId, docs: list }),
      () => current && setDocs((was) => (was?.for === sessionId ? was : { for: sessionId, docs: null })),
    );
    return () => {
      current = false;
    };
  }, [sessionId, version]);
  return docs?.for === sessionId ? docs.docs : null;
}

/**
 * The diffs of these tasks, each fetched once while `enabled`. A task maps to its diff, or to null
 * when it couldn't be read; a task not in the map is still to come.
 */
export function useTaskDiffs(tasks: readonly TaskView[], enabled: boolean): Record<string, string | null> {
  const [diffs, setDiffs] = useState<Record<string, string | null>>({});
  const asked = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const key = enabled ? tasks.map((task) => task.id).join(",") : "";
  useEffect(() => {
    if (!key) return;
    for (const id of key.split(",")) {
      if (asked.current.has(id)) continue;
      asked.current.add(id);
      api.taskDiff(id).then(
        (diff) => mounted.current && setDiffs((was) => ({ ...was, [id]: diff })),
        () => mounted.current && setDiffs((was) => ({ ...was, [id]: null })),
      );
    }
  }, [key]);
  return diffs;
}

/** The diffs of this chat's decided tasks, fetched when the Files tab first shows (U-09). */
export function useDecidedDiffs(tasks: readonly TaskView[], enabled: boolean): Record<string, string | null> {
  return useTaskDiffs(tasksNeedingDiff(tasks), enabled);
}
