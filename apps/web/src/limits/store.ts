import { useEffect, useSyncExternalStore } from "react";
import { Usage } from "@warpcore/contracts";
import { Budgets, ChatBudget, type Budget } from "@warpcore/contracts/budgets";
import { ApiFailure, apiRequest } from "../chat/api";

/**
 * What each agent has left, and the limits the person set, shared by Providers, the chat box, a project's About, and the
 * sidebar. Read again while anything shows it. Only the desktop app has these: a server answers 404.
 */
export type Limits = { usage: Usage; budgets: Budgets };
type State = { data: Limits | null; failed: boolean; /** There are none here. */ off: boolean };

const EVERY_MS = 60_000;

let state: State = { data: null, failed: false, off: false };
let asked = 0;
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
  listeners.forEach((listener) => listener());
};

export async function loadLimits(): Promise<void> {
  const mine = ++asked;
  try {
    const [usage, budgets] = await Promise.all([apiRequest(Usage, "/usage"), apiRequest(Budgets, "/budgets")]);
    if (mine === asked) set({ data: { usage, budgets }, failed: false, off: false });
  } catch (err) {
    if (mine !== asked) return;
    // The last good numbers stay.
    set({ ...state, failed: true, off: err instanceof ApiFailure && err.status === 404 });
  }
}

/** Shows at once. What didn't save goes back, and the caller says so. */
export async function saveBudgets(next: Budgets): Promise<void> {
  const before = state.data;
  if (!before) return;
  const mine = ++asked;
  set({ ...state, data: { ...before, budgets: next } });
  try {
    const saved = await apiRequest(Budgets, "/budgets", next, "PUT");
    if (mine === asked) set({ ...state, data: { ...state.data!, budgets: saved }, failed: false });
  } catch (err) {
    if (mine === asked) set({ ...state, data: { ...state.data!, budgets: before.budgets } });
    throw err;
  }
}

/** What a chat's next message would use, and who else could answer it. */
export function nextBudget(chat: { alias: string; projectId: string | null; budgetId: string | null; repo: boolean }): Promise<ChatBudget> {
  const query = new URLSearchParams({ alias: chat.alias, repo: String(chat.repo), ...(chat.projectId && { projectId: chat.projectId }), ...(chat.budgetId && { budgetId: chat.budgetId }) });
  return apiRequest(ChatBudget, `/budgets/next?${query}`);
}

const look = () => {
  if (document.visibilityState === "visible") void loadLimits();
};
function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    timer = setInterval(look, EVERY_MS);
    document.addEventListener("visibilitychange", look);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", look);
  };
}

export function useLimits(): State {
  const now = useSyncExternalStore(subscribe, () => state, () => state);
  useEffect(() => void loadLimits(), []);
  return now;
}

/** For tests. */
export function resetLimits() {
  asked += 1;
  state = { data: null, failed: false, off: false };
}

/** An agent's own limit, for anything the others don't cover. */
export const isOwn = (it: Budget) => !it.pastPlan && it.uses.length === 0 && it.projectIds.length === 0;

/** A job's agents in the order work uses them, with paid use past a plan as a line of its own. */
export function inOrder({ budgets, order }: Budgets, alias: string): Budget[] {
  const ranks = order[alias] ?? [];
  const at = (it: Budget) => (ranks.includes(it.id) ? ranks.indexOf(it.id) : ranks.length);
  return budgets.filter((it) => isOwn(it) || it.pastPlan).sort((a, b) => at(a) - at(b));
}
