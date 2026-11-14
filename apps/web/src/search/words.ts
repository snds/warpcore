import { searchWords, type TaskView } from "@warpcore/contracts";

/** Where Search looks: everything, or one kind. The Docs chip holds canvases and notes. */
export const SCOPES = ["all", "tasks", "docs", "chats"] as const;
export type Scope = (typeof SCOPES)[number];
export const scopeOf = (value: string | null): Scope => SCOPES.find((scope) => scope === value) ?? "all";

/** A section shows this many results at most. The server sends no more chats than this for one search. */
export const SECTION_LIMIT = 30;
/** The server lists the newest 200 tasks, so that is all a search of them covers. */
export const TASK_CAP = 200;

/** What to ask for, or null when there is nothing to search: no words, or punctuation alone. */
export const queryOf = (text: string): string | null => (searchWords(text).length > 0 ? text.trim() : null);

const wordsIn = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * Whether a text holds every word of a search, each as the start of one of its words. The server
 * searches chats and docs this way, so tasks, which are searched on this device, match the same.
 */
export function holdsWords(text: string, words: readonly string[]): boolean {
  if (words.length === 0) return false;
  const have = wordsIn(text);
  return words.every((word) => have.some((one) => one.startsWith(word)));
}

/** The tasks whose title or instructions hold the words, in the order given (newest first). */
export const tasksMatching = (tasks: readonly TaskView[], query: string): TaskView[] => {
  const words = searchWords(query);
  return tasks.filter((task) => holdsWords(`${task.title} ${task.instructions}`, words));
};
