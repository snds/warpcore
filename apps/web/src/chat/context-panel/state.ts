import { htmlBlocksIn } from "../../artifacts/html-blocks";
import { isJustAnswered, isTaskActive, isTaskEnded, type FileChange, type TaskView } from "@warpcore/contracts";

/**
 * The chat workspace's rules, as pure functions so they can be tested without a browser (Warpcore
 * U-09): which state the context panel is in, what each tab counts, and how the Tasks and Files tabs
 * sort what they show.
 */

/**
 * The panel's tabs. A project's own chat has two (TH.5): `threads`, the project's board, and
 * `overview`, shown as Context. A thread in a project adds Context to the chat's four; a chat in no
 * project has the four alone.
 */
export const CONTEXT_TABS = ["threads", "overview", "tasks", "artifacts", "envs", "files"] as const;
export type ContextTab = (typeof CONTEXT_TABS)[number];

/** Where a chat is: a project's own chat, a thread in a project, or a chat in no project. */
export type ChatPlace = "project" | "thread" | "chat";

/** The tabs a chat's panel has, in order (TH.5). */
export function tabsFor(place: ChatPlace): readonly ContextTab[] {
  if (place === "project") return ["threads", "overview"];
  if (place === "thread") return ["overview", "tasks", "artifacts", "envs", "files"];
  return ["tasks", "artifacts", "envs", "files"];
}

/**
 * The tab shown for the one kept: itself where this chat has it, else the nearest it does. The kept
 * choice stays as it was, so it comes back in the next chat that has it.
 */
export function shownTabFor(tab: ContextTab, place: ChatPlace): ContextTab {
  const has = tabsFor(place);
  if (has.includes(tab)) return tab;
  if (place === "project") return tab === "tasks" ? "threads" : tab === "envs" || tab === "files" || tab === "artifacts" ? "overview" : "threads";
  return tab === "threads" ? (place === "thread" ? "overview" : "tasks") : "tasks";
}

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
  // TH.5: no rail. The panel is open or hidden; a rail kept from before comes back hidden.
  if (kept === "open" || kept === "hidden") return kept;
  if (kept === "rail") return "hidden";
  return legacyOpen === "1" ? "open" : "hidden";
}

/** The tab kept on the device. None yet: Threads, which a thread shows as Context and a chat in no project as Tasks. */
export function storedTab(kept: string | null): ContextTab {
  return (CONTEXT_TABS as readonly string[]).includes(kept ?? "") ? (kept as ContextTab) : "threads";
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
  return listGivesWay({ crowded, state }) ? "hidden" : state;
}

/** What the panel's controls ask for. `collapse` is the open panel's head; `hide` the rail's foot; `show` the focus head. */
export type ContextAsk = "collapse" | "expand" | "hide" | "show";

export function nextState(state: ContextState, ask: ContextAsk): ContextState {
  switch (ask) {
    case "collapse":
      return state === "open" ? "hidden" : state;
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
 *
 * Work asked for here carries on over several messages, so it sits where it last moved; the newest one stays at the
 * foot until it's settled. One that was only a question has its answer in the chat, and shows no card.
 */
export function tasksAmongMessages(messages: readonly { id: string; createdAt: string }[], tasks: readonly TaskView[]): { before: TaskView[]; after: Map<string, TaskView[]> } {
  const before: TaskView[] = [];
  const after = new Map<string, TaskView[]>();
  const shown = tasks.filter((task) => !isJustAnswered(task));
  const newest = newestAsked(shown);
  const settled = (task: TaskView) => task !== newest || task.resolution !== null || task.state === "stopped";
  const at_ = (task: TaskView) => (!task.asked ? task.createdAt : settled(task) ? task.updatedAt : "~");
  const oldestFirst = [...shown].sort((a, b) => at_(a).localeCompare(at_(b)) || a.id.localeCompare(b.id));
  for (const task of oldestFirst) {
    let at: string | null = null;
    for (const message of messages) {
      if (message.createdAt <= at_(task)) at = message.id;
      else break;
    }
    if (at === null) before.push(task);
    else after.set(at, [...(after.get(at) ?? []), task]);
  }
  return { before, after };
}

/** The work asked for last in this chat. */
export const newestAsked = (tasks: readonly TaskView[]): TaskView | null =>
  tasks.filter((task) => task.asked).reduce<TaskView | null>((last, task) => (!last || task.createdAt > last.createdAt ? task : last), null);

/** A diff's size, read from its lines: files, lines added, lines taken out. */
export function diffStats(diff: string): { files: number; added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++") || line.startsWith("---")) continue;
    if (line.startsWith("+")) added++;
    else if (line.startsWith("-")) removed++;
  }
  return { files: filesInDiff(diff).length, added, removed };
}

/** A page a reply made: a fenced ```html block in a loaded message. `at` is `<seq>.<n>`, the n-th page of that message, from 1. */
export type PageInView = { at: string; messageId: string; title: string; lines: number; createdAt: string };

/**
 * Pages in view (Warpcore U-09): the fenced `html` blocks of the loaded replies, oldest first. Only
 * what is loaded is known, so these are never counted.
 */
export function pagesIn(messages: readonly { id: string; seq: number; role: string; content: string; createdAt: string }[]): PageInView[] {
  const pages: PageInView[] = [];
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    htmlBlocksIn(message.content).forEach((block, at) => {
      pages.push({ at: `${message.seq}.${at + 1}`, messageId: message.id, title: block.title, lines: block.lines, createdAt: message.createdAt });
    });
  }
  return pages;
}

/**
 * The download sources a chat's tasks may read from (Warpcore U-09): those for every project, and
 * those that name this chat's project.
 */
export function sourcesForChat<T extends { projects: readonly string[] }>(sources: readonly T[], projectTag: string | null): T[] {
  return sources.filter((source) => source.projects.length === 0 || (projectTag !== null && source.projects.includes(projectTag)));
}

/** What the chat context strip says (Warpcore U-04, chat workspace M1). Null when the chat has nothing to show. */
export type ContextStripFacts = { live: boolean; running: number; tasks: number; artifacts: number; title: string };

/**
 * The phone's chat context strip: `Context · 02 running` while tasks of this chat run, else
 * `Context · 03 tasks · 04 artifacts`. Its title is the newest running task, else the newest open
 * task or artifact. No strip for a chat with neither: ended tasks don't count.
 */
export function contextStrip(tasks: readonly TaskView[], artifacts: readonly { title: string; at: string }[]): ContextStripFacts | null {
  const newest = <T extends { at: string }>(list: T[]) => [...list].sort((a, b) => b.at.localeCompare(a.at))[0];
  // Open tasks only, as the Tasks chip counts them (Warpcore 11): ended tasks are not status, so they
  // neither name the strip nor make it show.
  const open = tasks.filter((task) => !isTaskEnded(task.state));
  const running = open.filter((task) => isTaskActive(task.state) && !task.stopping);
  if (open.length === 0 && artifacts.length === 0) return null;
  const pick = running.length
    ? newest(running.map((task) => ({ title: task.title, at: task.createdAt })))
    : newest([...open.map((task) => ({ title: task.title, at: task.createdAt })), ...artifacts]);
  return { live: running.length > 0, running: running.length, tasks: open.length, artifacts: artifacts.length, title: pick!.title };
}
