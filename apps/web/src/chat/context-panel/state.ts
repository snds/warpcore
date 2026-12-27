import { htmlBlocksIn } from "../../artifacts/html-blocks";
import { isJustAnswered, isTaskActive, isTaskEnded, type FileChange, type TaskView } from "@warpcore/contracts";

/**
 * The chat workspace's rules, as pure functions so they can be tested without a browser (Warpcore
 * U-09): which state the panel is in, which tabs it has, and what they show.
 */

/**
 * The panel's tabs (Sean, 2026-12-26). A chat has what its work changed, once something has, then its repo's files, what
 * it made, and what it runs on. A project's own chat starts with the project's threads instead.
 */
export const CONTEXT_TABS = ["changes", "threads", "files", "artifacts", "about"] as const;
export type ContextTab = (typeof CONTEXT_TABS)[number];

/** Where a chat is: a project's own chat, a thread in a project, or a chat in no project. */
export type ChatPlace = "project" | "thread" | "chat";

/** The tabs a chat's panel has, in order. */
export function tabsFor(place: ChatPlace, changes: boolean): readonly ContextTab[] {
  const tabs: ContextTab[] = [...(changes ? (["changes"] as const) : []), "files", "artifacts", "about"];
  return place === "project" ? ["threads", ...tabs] : tabs;
}

/** The tab shown for the one kept: itself where this chat has it, else the first. The kept choice comes back in the next chat that has it. */
export const shownTabFor = (tab: ContextTab, tabs: readonly ContextTab[]): ContextTab => (tabs.includes(tab) ? tab : tabs[0]!);

/**
 * The work whose changes the panel shows: the one asked for, else the one that waits to be sent, else the newest that
 * was. `kept` is the one shown until now: it stays while the agent works on it again.
 */
export function changesOf(tasks: readonly TaskView[], asked: string | null, kept: string | null = null): TaskView | null {
  const named = tasks.find((task) => task.id === asked);
  if (named) return named;
  const newest = (list: TaskView[]) => list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
  return (
    newest(tasks.filter((task) => task.waiting?.kind === "proposal")) ??
    tasks.find((task) => task.id === kept && isTaskActive(task.state)) ??
    newest(tasks.filter((task) => task.resolution === "applied"))
  );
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

/** Tabs from before, by what took their place. */
const FORMER: Record<string, ContextTab> = { overview: "about", envs: "about", tasks: "changes" };

/** The tab kept on the device. None yet: Changes, which shows as the chat's first. */
export function storedTab(kept: string | null): ContextTab {
  return (CONTEXT_TABS as readonly string[]).includes(kept ?? "") ? (kept as ContextTab) : (FORMER[kept ?? ""] ?? "changes");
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

/** A task has a diff: one waits on its proposal, or its proposal was decided. Known without a fetch. */
export function hasDiff(task: TaskView): boolean {
  return task.waiting?.kind === "proposal" || task.resolution !== null;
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

/** What each task read from the workspace: the files Synapse attached. */
export function readByTask(task: TaskView): { path: string; tokens: number }[] {
  return task.context?.state === "attached" ? task.context.files : [];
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
