import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { isTaskActive, type Doc, type TaskView } from "@warpcore/contracts";
import { useSessionTasks } from "../../tasks/tasks-state";
import { api } from "../api";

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

/** What a piece of work changed, and what its last round changed. `diff` is null until it's here, and `""` for none. */
export type Changes = { task: TaskView; diff: string | null; latest: string | null };

/** Read again each time the work stops with new changes. While it works, the last ones stand. */
export function useChanges(task: TaskView | null, enabled: boolean): Changes | null {
  const [read, setRead] = useState<{ id: string; at: string; diff: string; latest: string | null } | null>(null);
  const id = task?.id ?? null;
  const at = task && !isTaskActive(task.state) ? task.updatedAt : null;
  const had = read?.id === id ? read : null;
  const need = enabled && id !== null && (at === null ? had === null : had?.at !== at);
  useEffect(() => {
    if (!need || !id) return;
    let current = true;
    api.taskDiffs(id).then(
      async ({ diff, earlier }) => {
        const latest = earlier ? await api.latestFix(id).catch(() => null) : null;
        if (current) setRead({ id, at: at ?? "", diff, latest });
      },
      () => current && setRead({ id, at: at ?? "", diff: "", latest: null }),
    );
    return () => {
      current = false;
    };
  }, [need, id, at]);
  return useMemo(() => (task ? { task, diff: had?.diff ?? null, latest: had?.latest ?? null } : null), [had?.diff, had?.latest, task]);
}
