import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isTaskActive, type TasksResponse, type TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";

/** Often enough that a question shows up soon on another device; the server holds the truth. */
const WAITING_MS = 15_000;
/** While a run is under way here. */
const LIVE_MS = 2_500;

type NeedsYou = {
  /** Conversations with a task waiting on a person. Null until first known. */
  sessions: Set<string> | null;
  /** How much work sits in Needs you: what waits on the person, and what failed (./work-groups.ts). */
  count: number;
  /**
   * The tasks that wait on the person, the one waiting longest first: the shell's needs-you block
   * and strip show the first (Warpcore U-04). Empty until first known.
   */
  tasks: TaskView[];
  /** When `tasks` arrived on this device, for the time a question has left (its `expiresInMs` is from then). */
  at: number;
  refresh: () => void;
};

const NeedsYouContext = createContext<NeedsYou>({ sessions: null, count: 0, tasks: [], at: 0, refresh: () => {} });
export const useNeedsYou = () => useContext(NeedsYouContext);

/** Calls `run` now, every `ms` while the page is showing, and whenever the person comes back to it. */
export function usePolling(run: () => void, ms: number | null) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (ms === null) return;
    latest.current();
    const onReturn = () => {
      if (document.visibilityState === "visible") latest.current();
    };
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") latest.current();
    }, ms);
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
    };
  }, [ms]);
}

/** One piece of work by its id: from what waits when it's there, else read once. Null until known, or when it's gone. */
export function useWork(id: string | null): TaskView | null {
  const waiting = useNeedsYou().tasks.find((task) => task.id === id);
  const [read, setRead] = useState<TaskView | null>(null);
  const wanted = waiting ? null : id;
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    // Quiet when it fails: the screen itself says when the work is gone.
    api.task(wanted).then((r) => live && setRead(r.task), () => undefined);
    return () => {
      live = false;
    };
  }, [wanted]);
  return waiting ?? (read?.id === id ? read : null);
}

/** The task that has waited longest first: its last change is when it started to wait. */
export const oldestFirst = (tasks: TaskView[]) => [...tasks].sort((a, b) => String(a.updatedAt ?? "").localeCompare(String(b.updatedAt ?? "")) || String(a.id).localeCompare(String(b.id)));

/**
 * What needs a person, across every conversation, for the nav and the list's dots. It's the server's
 * state, so answering on one device clears the dot on all of them by their next look.
 */
export function WaitingTasksProvider({ children }: { children: ReactNode }) {
  const [waiting, setWaiting] = useState<{ tasks: TaskView[]; at: number } | null>(null);
  // Failed work is only counted: it asks nothing, so it never shows in the strip or as a chat's dot.
  const [broken, setBroken] = useState(0);
  const refresh = useCallback(() => {
    // Quiet when either fails: offline is normal, and the next look will do.
    api.tasks({ state: "failed" }).then(
      (r) => setBroken(r.tasks.filter((task) => task.state === "failed").length),
      () => undefined,
    );
    api.tasks({ state: "needs_you" }).then(
      (r) => setWaiting({ tasks: oldestFirst(r.tasks), at: Date.now() }),
      () => undefined,
    );
  }, []);
  usePolling(refresh, WAITING_MS);
  // Work deleted or changed in the app is counted again at once.
  useEffect(() => {
    window.addEventListener(TASKS_CHANGED, refresh);
    return () => window.removeEventListener(TASKS_CHANGED, refresh);
  }, [refresh]);
  const value = useMemo<NeedsYou>(
    () => ({ sessions: waiting ? new Set(waiting.tasks.flatMap((task) => (task.sessionId ? [task.sessionId] : []))) : null, count: (waiting?.tasks.length ?? 0) + broken, tasks: waiting?.tasks ?? [], at: waiting?.at ?? 0, refresh }),
    [refresh, waiting, broken],
  );
  return <NeedsYouContext.Provider value={value}>{children}</NeedsYouContext.Provider>;
}

/** Sent on `window` when something outside the task screens (a chat reply) made or changed a chat's tasks. */
export const TASKS_CHANGED = "warpcore:tasks-changed";
export const tasksChanged = (sessionId: string) => window.dispatchEvent(new CustomEvent(TASKS_CHANGED, { detail: { sessionId } }));

export const CANT_RUN = "Work can't run on this server yet.";
/** Why tasks can't run here, in the server's words when the person can fix it. Null when they can. */
export const cantRun = (r: TasksResponse) => (r.available ? null : (r.unavailable ?? CANT_RUN));

/** A conversation's tasks, newest first, looked at more often while one is running. */
export function useSessionTasks(sessionId: string) {
  const [tasks, setTasks] = useState<TaskView[] | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { refresh: refreshNeedsYou } = useNeedsYou();
  const shownFor = useRef(sessionId);

  const load = useCallback(() => {
    api.tasks({ sessionId }).then(
      (r) => {
        if (shownFor.current !== sessionId) return;
        setTasks(r.tasks);
        setBlocked(cantRun(r));
        setFailed(false);
      },
      () => {
        if (shownFor.current === sessionId) setFailed(true);
      },
    );
  }, [sessionId]);

  useEffect(() => {
    shownFor.current = sessionId;
    setTasks(null);
  }, [sessionId]);

  const live = tasks?.some((task) => isTaskActive(task.state) || task.stopping) ?? false;
  usePolling(load, live ? LIVE_MS : WAITING_MS);
  // A reply that started a task says so at once, so it shows in the chat without waiting for the next look.
  useEffect(() => {
    const changed = (event: Event) => {
      if ((event as CustomEvent<{ sessionId: string }>).detail?.sessionId === sessionId) load();
    };
    window.addEventListener(TASKS_CHANGED, changed);
    return () => window.removeEventListener(TASKS_CHANGED, changed);
  }, [load, sessionId]);

  /** A task as an action left it, before the next look. */
  const put = useCallback(
    (task: TaskView) => {
      setTasks((list) => (list?.some((t) => t.id === task.id) ? list.map((t) => (t.id === task.id ? task : t)) : [task, ...(list ?? [])]));
      refreshNeedsYou();
    },
    [refreshNeedsYou],
  );

  return { tasks, blocked, failed, reload: load, put };
}

/** The server sends the newest 200 tasks (`list` in the API's task store). */
export const TASKS_CAP = 200;

/**
 * Every task, from every chat: the Tasks section's list. Looked at more often while one runs. A read
 * that fails keeps the last good answer and says it failed (decisions §9). `load` settles when the
 * read has, so pull to refresh and Check again can wait on it.
 */
// The last list read, kept between visits: a page that comes back (Home) draws what it had at once instead of
// starting empty and filling in, which flashed (visual QA, 2026-11-29).
let lastAllTasks: TaskView[] | null = null;

/** A task deleted here: out of the kept list at once, and every list mounted now looks again. */
export function forgetTask(id: string, sessionId: string | null) {
  lastAllTasks = lastAllTasks?.filter((task) => task.id !== id) ?? null;
  tasksChanged(sessionId ?? "");
}

export function useAllTasks() {
  const [tasks, setTasks] = useState<TaskView[] | null>(lastAllTasks);
  useEffect(() => {
    lastAllTasks = tasks;
  }, [tasks]);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(
    () =>
      api.tasks().then(
        (r) => {
          if (!alive.current) return;
          setTasks(r.tasks);
          setFailed(false);
        },
        () => {
          if (alive.current) setFailed(true);
        },
      ),
    [],
  );
  const live = tasks?.some((task) => isTaskActive(task.state) || task.stopping) ?? false;
  usePolling(load, live ? LIVE_MS : WAITING_MS);
  // A task deleted or made elsewhere in the app shows here without waiting for the next look.
  useEffect(() => {
    const changed = () => void load();
    window.addEventListener(TASKS_CHANGED, changed);
    return () => window.removeEventListener(TASKS_CHANGED, changed);
  }, [load]);

  /** A task as an action left it, before the next look. */
  const put = useCallback((task: TaskView) => setTasks((list) => list?.map((t) => (t.id === task.id ? task : t)) ?? list), []);

  return { tasks, failed, load, put };
}
