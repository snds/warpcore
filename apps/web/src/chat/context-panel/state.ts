import { isTaskActive, isTaskEnded, type FileChange, type TaskView } from "@warpcore/contracts";

/**
 * The chat workspace's rules, as pure functions so they can be tested without a browser (Warpcore
 * U-09): which state the context panel is in, what each tab counts, and how the Tasks and Files tabs
 * sort what they show.
 */

/** The four tabs, always all four, so the panel keeps its shape from one chat to the next. */
export const CONTEXT_TABS = ["tasks", "artifacts", "envs", "files"] as const;
export type ContextTab = (typeof CONTEXT_TABS)[number];

/** `open`: the tabs, 400 wide. `rail`: icons and counts, 48 wide (the default). `hidden`: the chat alone. */
export type ContextState = "open" | "rail" | "hidden";

export const CONTEXT_KEY = "warpcore.context";
export const CONTEXT_TAB_KEY = "warpcore.contextTab";
/** Before the chat workspace the panel was open or closed, and closed was where it started. */
export const LEGACY_PANEL_KEY = "warpcore.panelOpen";

/**
 * The state kept on the device. Nothing kept: the rail (question 23). A panel left open before the
 * chat workspace comes back open; one left closed starts on the rail, like a first visit.
 */
export function storedState(kept: string | null, legacyOpen: string | null): ContextState {
  if (kept === "open" || kept === "rail" || kept === "hidden") return kept;
  return legacyOpen === "1" ? "open" : "rail";
}

export function storedTab(kept: string | null): ContextTab {
  return (CONTEXT_TABS as readonly string[]).includes(kept ?? "") ? (kept as ContextTab) : "tasks";
}

/**
 * Under 1280 px an expanded window holds the conversation and one companion. An open panel takes the
 * chat list's room, so the list gives way while it's open; the rail is thin enough for both.
 */
export function listGivesWay({ crowded, state }: { crowded: boolean; state: ContextState }): boolean {
  return crowded && state === "open";
}

/** Bringing the chat list back where it gave way turns the panel to its rail, so both fit. */
export function stateAfterShowingList({ crowded, state }: { crowded: boolean; state: ContextState }): ContextState {
  return listGivesWay({ crowded, state }) ? "rail" : state;
}

/** What the panel's controls ask for. `collapse` is the open panel's head; `hide` the rail's foot; `show` the focus head. */
export type ContextAsk = "collapse" | "expand" | "hide" | "show";

export function nextState(state: ContextState, ask: ContextAsk): ContextState {
  switch (ask) {
    case "collapse":
      return state === "open" ? "rail" : state;
    case "expand":
    case "show":
      return "open";
    case "hide":
      return "hidden";
  }
}

/** A count shows only above 0 (U-09): nothing at all is said for none. */
export const shownCount = (n: number | null): number | undefined => (n === null || n <= 0 ? undefined : n);

/** Tasks: this chat's tasks that haven't ended, waiting and planned ones included. */
export function tasksCount(tasks: readonly TaskView[]): number {
  return tasks.filter((task) => !isTaskEnded(task.state)).length;
}

/** A task of this chat is running now, and the Tasks tab is drawn in the live ink. */
export function tasksLive(tasks: readonly TaskView[]): boolean {
  return tasks.some((task) => isTaskActive(task.state) && !task.stopping);
}

/** A task has a diff: one waits on its proposal, or its proposal was decided. Known without a fetch. */
export function hasDiff(task: TaskView): boolean {
  return task.waiting?.kind === "proposal" || task.resolution !== null;
}

/**
 * Artifacts: canvases, notes and diffs. Pages are not counted: only the loaded messages are known,
 * so any number would be a guess about the rest.
 */
export function artifactsCount(docs: readonly unknown[] | null, tasks: readonly TaskView[]): number | null {
  if (docs === null) return null;
  return docs.length + tasks.filter(hasDiff).length;
}

/** The files a task's diff touches, read from its headers, with what happened to each. */
export function filesInDiff(diff: string): FileChange[] {
  const files: FileChange[] = [];
  let current: FileChange | null = null;
  for (const line of diff.split("\n")) {
    const header = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
    if (header) {
      current = { path: header[2]!, change: "modified" };
      files.push(current);
    } else if (current && line.startsWith("new file mode")) current.change = "added";
    else if (current && line.startsWith("deleted file mode")) current.change = "deleted";
    else if (current && line.startsWith("rename to ")) {
      current.change = "renamed";
      current.path = line.slice("rename to ".length);
    }
  }
  return files;
}

/** The tasks whose changed files take a fetch: decided ones, whose proposal is gone. */
export function tasksNeedingDiff(tasks: readonly TaskView[]): TaskView[] {
  return tasks.filter((task) => task.waiting?.kind !== "proposal" && task.resolution !== null);
}

/** What each task changed: from its proposal, or from its diff once fetched. Null while a diff is still to come. */
export function changedByTask(task: TaskView, diffs: Readonly<Record<string, string | null>>): FileChange[] | null {
  if (task.waiting?.kind === "proposal") return task.waiting.files;
  if (task.resolution === null) return [];
  if (!(task.id in diffs)) return null;
  const diff = diffs[task.id];
  return diff ? filesInDiff(diff) : [];
}

/** What each task read from the workspace: the files Synapse attached. */
export function readByTask(task: TaskView): { path: string; tokens: number }[] {
  return task.context?.state === "attached" ? task.context.files : [];
}

/**
 * Files: every path read plus every path changed, each once. Null until every changed file is known,
 * which the tab shows as `…`.
 */
export function filesCount(tasks: readonly TaskView[], diffs: Readonly<Record<string, string | null>>): number | null {
  const paths = new Set<string>();
  for (const task of tasks) {
    for (const file of readByTask(task)) paths.add(file.path);
    const changed = changedByTask(task, diffs);
    if (changed === null) return null;
    for (const file of changed) paths.add(file.path);
  }
  return paths.size;
}

/** Newest first, as the server lists them; the same order on every look. */
const newestFirst = (a: TaskView, b: TaskView) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
/** Longest waiting first: a task's last change is when it started to wait. */
const oldestWaiting = (a: TaskView, b: TaskView) => a.updatedAt.localeCompare(b.updatedAt) || a.id.localeCompare(b.id);

/** `This chat`'s order: planned, then running (and held), then ended. */
function stage(task: TaskView): number {
  if (task.state === "planned") return 0;
  if (isTaskEnded(task.state)) return 2;
  return 1;
}

export type TasksTabRows = {
  /** The one block at the top: this chat's task that has waited longest. */
  block: TaskView | null;
  /** The other tasks of this chat that wait, as rows. */
  waiting: TaskView[];
  /** The rest of this chat's tasks: planned, running, ended. */
  here: TaskView[];
  /** Other chats' tasks that run or wait. */
  elsewhere: TaskView[];
};

/**
 * The Tasks tab's sections. `others` are tasks the shell knows run or wait anywhere (the needs-you
 * read and the running read); the ones that belong to this chat are already in `tasks`.
 */
export function tasksTabRows(sessionId: string, tasks: readonly TaskView[], others: readonly TaskView[]): TasksTabRows {
  const waiting = tasks.filter((task) => task.state === "needs_you").sort(oldestWaiting);
  const here = tasks.filter((task) => task.state !== "needs_you").sort((a, b) => stage(a) - stage(b) || newestFirst(a, b));
  const seen = new Set<string>();
  const elsewhere = others
    .filter((task) => task.sessionId !== sessionId && (task.state === "needs_you" || (isTaskActive(task.state) && !task.stopping)))
    .filter((task) => !seen.has(task.id) && Boolean(seen.add(task.id)))
    .sort(newestFirst);
  return { block: waiting[0] ?? null, waiting: waiting.slice(1), here, elsewhere };
}

/**
 * Where each task sits among the messages: after the last message sent at or before it was made.
 * Tasks made before the first loaded message come first (`-1`). The keys are message ids.
 */
export function tasksAmongMessages(messages: readonly { id: string; createdAt: string }[], tasks: readonly TaskView[]): { before: TaskView[]; after: Map<string, TaskView[]> } {
  const before: TaskView[] = [];
  const after = new Map<string, TaskView[]>();
  const oldestFirst = [...tasks].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  for (const task of oldestFirst) {
    let at: string | null = null;
    for (const message of messages) {
      if (message.createdAt <= task.createdAt) at = message.id;
      else break;
    }
    if (at === null) before.push(task);
    else after.set(at, [...(after.get(at) ?? []), task]);
  }
  return { before, after };
}
