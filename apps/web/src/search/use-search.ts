import { useCallback, useEffect, useRef, useState } from "react";
import type { LibraryItem, SearchResult, TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { queryOf, SECTION_LIMIT, TASK_CAP, tasksMatching } from "./words";

/** Long enough that typing a word asks once, short enough to feel like it's keeping up. */
export const SEARCH_DELAY_MS = 200;

/**
 * One section's search. `more` says the section holds its limit and there may be more behind it.
 * Each section asks by itself, so one that fails leaves the others standing.
 */
export type Found<T> = { state: "idle" } | { state: "searching" } | { state: "failed" } | { state: "done"; items: T[]; more: boolean };

const IDLE = { state: "idle" } as const;

/** The words once the person has stopped typing for a moment. The first words, from the address, at once. */
function useSettled(text: string): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    if (text === settled) return;
    const timer = setTimeout(() => setSettled(text), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [settled, text]);
  return settled;
}

/**
 * Asks once for each query, and again on `retry`. `exact` says the answer is everything there is, so
 * a section is over its limit only when there is one more than fits. Without it the server stopped
 * at the limit by itself, and a full section may have more.
 */
function useFound<T>(query: string | null, ask: (query: string) => Promise<T[]>, exact: boolean, version: number): [Found<T>, () => void] {
  const [found, setFound] = useState<Found<T>>(IDLE);
  const [tries, setTries] = useState(0);
  const latest = useRef(ask);
  latest.current = ask;

  useEffect(() => {
    if (query === null) {
      setFound(IDLE);
      return;
    }
    let current = true;
    setFound({ state: "searching" });
    latest.current(query).then(
      (items) => {
        if (current) setFound({ state: "done", items: items.slice(0, SECTION_LIMIT), more: exact ? items.length > SECTION_LIMIT : items.length >= SECTION_LIMIT });
      },
      () => {
        if (current) setFound({ state: "failed" });
      },
    );
    return () => {
      current = false;
    };
  }, [exact, query, tries, version]);

  return [found, useCallback(() => setTries((n) => n + 1), [])];
}

export type Search = {
  /** What is being searched for, or null while there is nothing to search: no words, or punctuation alone. */
  query: string | null;
  tasks: Found<TaskView>;
  /** The task list came back at the server's limit, so older tasks were not searched. */
  tasksCapped: boolean;
  canvases: Found<LibraryItem>;
  notes: Found<LibraryItem>;
  chats: Found<SearchResult>;
  retry: { tasks: () => void; canvases: () => void; notes: () => void; chats: () => void };
  /** Asks for the chats again, after one was renamed, archived or deleted from its row. */
  refreshChats: () => void;
};

/**
 * Everything that matches the words: tasks, canvases, notes and chats, each asked for by itself.
 * It waits for a pause in typing. The server searches chats and docs. It has no search of tasks,
 * so the list of them is read once and searched here, by title and instructions.
 */
export function useSearch(text: string): Search {
  const settled = useSettled(text);
  // Emptied or down to punctuation: nothing to search, at once. New words: once the typing pauses.
  const query = queryOf(text) === null ? null : queryOf(settled);
  const [chatsVersion, setChatsVersion] = useState(0);
  const list = useRef<Promise<TaskView[]> | null>(null);
  const [tasksCapped, setTasksCapped] = useState(false);

  const askTasks = useCallback((words: string) => {
    list.current ??= api.tasks().then((answer) => {
      setTasksCapped(answer.tasks.length >= TASK_CAP);
      return answer.tasks;
    });
    const asked = list.current;
    // A list that couldn't be read is asked for again by the next search, or by Try again.
    asked.catch(() => {
      if (list.current === asked) list.current = null;
    });
    return asked.then((tasks) => tasksMatching(tasks, words));
  }, []);

  const [tasks, retryTasks] = useFound(query, askTasks, true, 0);
  const [canvases, retryCanvases] = useFound(query, (q) => api.library({ q, kind: "canvas" }), true, 0);
  const [notes, retryNotes] = useFound(query, (q) => api.library({ q, kind: "note" }), true, 0);
  const [chats, retryChats] = useFound(query, api.search, false, chatsVersion);

  return {
    query,
    tasks,
    tasksCapped,
    canvases,
    notes,
    chats,
    retry: { tasks: retryTasks, canvases: retryCanvases, notes: retryNotes, chats: retryChats },
    refreshChats: useCallback(() => setChatsVersion((n) => n + 1), []),
  };
}
