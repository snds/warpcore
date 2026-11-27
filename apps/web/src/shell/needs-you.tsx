import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AccessoryProps } from "@unicron/ui";
import type { ProjectNotify, TaskView } from "@warpcore/contracts";
import { useAppStatus } from "../chat/conversation-state";
import { useConversationPanel } from "../chat/panel-state";
import { taskPath, type Route } from "../chat/route";
import { useAllTasks, useNeedsYou } from "../tasks/tasks-state";
import { useProjectNotify } from "./projects";
import { count, countdown, meta, counted } from "./format";
import { navigate, useRoute } from "./navigation";
import { useToast } from "./toasts";

/**
 * Channel 3 of the five (cross-app decisions §1, Warpcore U-04): something waits on the person. On a
 * desktop and at medium width it is one `NeedsYou` block at the top of the content column, on every
 * screen; on a phone, the yellow status strip. Both show the task that has waited longest.
 *
 * One yellow shape at a time (rules 2.5 rule 7). A task's own block (its detail, the beside pane,
 * the context panel's Tasks tab) is the screen's one needs-you: while one is on screen it says so
 * with `useOwnNeedsYou(taskId)`, the top block and the strip show nothing, and the own block takes
 * the `· +1`. While the sign-in banner shows, nothing yellow shows: nothing can be answered then.
 */

type Own = { key: number; taskId: string };
type OwnRegistry = { own: Own[]; add: (taskId: string) => () => void };

const OwnContext = createContext<OwnRegistry>({ own: [], add: () => () => {} });

let nextKey = 0;

/** Under the shell: which tasks' own blocks are on screen now. */
export function OwnNeedsYouProvider({ children }: { children: ReactNode }) {
  const [own, setOwn] = useState<Own[]>([]);
  const add = useCallback((taskId: string) => {
    const entry = { key: ++nextKey, taskId };
    setOwn((list) => [...list, entry]);
    return () => setOwn((list) => list.filter((e) => e.key !== entry.key));
  }, []);
  const value = useMemo(() => ({ own, add }), [own, add]);
  return <OwnContext.Provider value={value}>{children}</OwnContext.Provider>;
}

/**
 * A task's own needs-you block is on screen. Call it in the block, with the task's id while the task
 * waits on the person (null otherwise). Returns `more`: how many other tasks wait, for the block's
 * `· +1` (Unicron's `NeedsYou more`). While it's mounted the shell's top block and strip stand down.
 */
export function useOwnNeedsYou(taskId: string | null | undefined): { more: number } {
  const { add } = useContext(OwnContext);
  const { tasks } = useNeedsYou();
  useEffect(() => (taskId ? add(taskId) : undefined), [add, taskId]);
  const others = tasks.filter((task) => task.id !== taskId).length;
  return { more: taskId ? others : 0 };
}

/** What a waiting task waits for, in the words its block and strip use. */
export type WaitingKind = "question" | "review" | "hold";

export function waitingKind(task: TaskView): WaitingKind {
  if (task.waiting?.kind === "question") return "question";
  if (task.waiting?.kind === "monitor") return "hold";
  // A proposal, or a task the server says needs the person before it has said what for.
  return task.waiting?.kind === "proposal" ? "review" : "hold";
}

/** The block's one solid action. It only opens the task: answering happens there. */
export const ACTION_WORD: Record<WaitingKind, string> = { question: "Answer", review: "Review", hold: "Open" };

export type TopNeedsYouInput = {
  /** The waiting tasks, the one waiting longest first. */
  waiting: TaskView[];
  /** Tasks whose own block is on screen. */
  own: string[];
  /** The task the screen itself is about (its page, or its changes), if any. */
  screenTask: string | null;
  /** The chat on screen, if any: its own tasks already show in its thread, so the block never repeats them. */
  screenSession?: string | null;
  signInShowing: boolean;
};

/**
 * Which waiting task the shell shows at the top of the content (or in the phone strip), and how many
 * more wait. Null when nothing waits, when a task's own block or page is on screen (that is the one
 * needs-you), or while the sign-in banner shows. Pure, for the tests.
 */
export function pickTopNeedsYou({ waiting: all, own, screenTask, screenSession = null, signInShowing }: TopNeedsYouInput): { task: TaskView; more: number } | null {
  // Nothing that arrives while you read may push the chat down (Sean, 2026-11-25): a task of this chat says so in the thread.
  const waiting = screenSession === null ? all : all.filter((t) => t.sessionId !== screenSession);
  if (signInShowing || waiting.length === 0) return null;
  if (own.length > 0) return null;
  const task = waiting[0]!;
  if (screenTask !== null && waiting.some((t) => t.id === screenTask)) return null;
  return { task, more: waiting.length - 1 };
}

/**
 * The task a route is about: a strip or block for it would only repeat the screen. That includes a task
 * or its diff open beside a chat (Warpcore U-10): its review on screen is that task's own block.
 */
export function screenTaskOf(route: Route): string | null {
  if (route.kind === "task" || route.kind === "task-review") return route.id;
  if (route.kind === "session" && route.beside && (route.beside.kind === "diff" || route.beside.kind === "task")) return route.beside.id;
  return null;
}

/** A clock that moves once a second while `on`. */
export function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

/** The shell's one waiting task, if it shows one here, with what's needed to draw it. */
export function useTopNeedsYou({ skipThisChat = false }: { skipThisChat?: boolean } = {}) {
  const route = useRoute();
  const { own } = useContext(OwnContext);
  const { tasks, at } = useNeedsYou();
  const { signInExpired } = useAppStatus();
  const picked = pickTopNeedsYou({ waiting: tasks, own: own.map((o) => o.taskId), screenTask: screenTaskOf(route), screenSession: skipThisChat && route.kind === "session" ? route.id : null, signInShowing: signInExpired });
  const question = picked?.task.waiting?.kind === "question" ? picked.task.waiting : null;
  const now = useNow(question !== null);
  const left = question ? Math.max(0, question.expiresInMs - Math.max(0, now - at)) : null;
  const open = useOpenWaiting();
  if (!picked) return null;
  const kind = waitingKind(picked.task);
  return { ...picked, kind, left, open: () => open(picked.task) };
}

/** Opens a waiting task: in its own chat, its place in the conversation panel; anywhere else, `/tasks/<id>`. */
function useOpenWaiting() {
  const route = useRoute();
  const panel = useConversationPanel();
  return (task: TaskView) => {
    if (route.kind === "session" && route.id === task.sessionId) {
      panel.setTaskId(task.id);
      panel.setOpen(true);
      return;
    }
    navigate(taskPath(task.id));
  };
}

/** The line under a waiting task's title: its time left, its changes, or what holds it. */
export function needsYouBody(task: TaskView, left: number | null, diffSize: string | null): string {
  const waiting = task.waiting;
  if (waiting?.kind === "question") return `Denies in ${countdown(left ?? waiting.expiresInMs)}`;
  if (waiting?.kind === "proposal") return meta(`${count(waiting.files.length)} ${waiting.files.length === 1 ? "file" : "files"} changed`, diffSize);
  if (waiting?.kind === "monitor") return meta("Held by the monitor", waiting.code);
  if (waiting?.kind === "result") return "Check the result";
  return "Waiting on you";
}

/**
 * The tasks that began to wait since the last look (TH.12): in `now` and not in `seen`. The first
 * look (`seen` null) raises none, since Home and the dot already say what was waiting before.
 */
export function newlyWaiting(seen: ReadonlySet<string> | null, now: readonly TaskView[]): TaskView[] {
  if (seen === null) return [];
  return now.filter((task) => !seen.has(task.id));
}

/**
 * Desktop and medium (TH.12, notices never move the page): what needs you is a Home row and the dot,
 * and a task that begins to wait raises one corner toast with its action, which moves nothing. Not
 * for a task whose own page or chat is open: the screen already shows it.
 */
export function NeedsYouToasts({ notify }: { notify: ReadonlyMap<string, ProjectNotify> }) {
  // `sessions` is null until what waits has been read once: the empty list before that is no look at all.
  const { tasks: all, sessions } = useNeedsYou();
  const tasks = sessions === null ? null : all;
  const route = useRoute();
  const toast = useToast();
  const [seen, setSeen] = useState<Set<string> | null>(null);
  const screenTask = screenTaskOf(route);
  const screenChat = route.kind === "session" ? route.id : null;
  useEffect(() => {
    if (!tasks) return;
    const fresh = newlyWaiting(seen, tasks);
    if (seen === null || tasks.length !== seen.size || fresh.length > 0) setSeen(new Set(tasks.map((t) => t.id)));
    for (const task of fresh) {
      if (task.id === screenTask || (task.sessionId && task.sessionId === screenChat)) continue;
      // Its project can ask for no toasts (Project Settings, Notifications): Home and the mark still say it waits.
      if (notify.get(task.projectId) === "nothing") continue;
      const kind = waitingKind(task);
      toast(task.title, { description: needsYouBody(task, null, null), action: { label: ACTION_WORD[kind], onClick: () => navigate(taskPath(task.id)) } });
    }
    // Only a change in what waits raises a toast; moving between screens doesn't.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks]);
  return null;
}

/**
 * The tasks that finished since the last look: done now, and known before as not done. The first look
 * (`before` null) raises none.
 */
export function newlyDone(before: ReadonlyMap<string, string> | null, now: readonly TaskView[]): TaskView[] {
  if (before === null) return [];
  return now.filter((task) => task.state === "done" && before.has(task.id) && before.get(task.id) !== "done");
}

/**
 * A toast when a task finishes, for a project that asks for one (Project Settings, Notifications: Needs you and
 * done). Not for a task whose own page or chat is open.
 */
export function DoneToasts({ notify }: { notify: ReadonlyMap<string, ProjectNotify> }) {
  const { tasks } = useAllTasks();
  const route = useRoute();
  const toast = useToast();
  const [before, setBefore] = useState<Map<string, string> | null>(null);
  const screenTask = screenTaskOf(route);
  const screenChat = route.kind === "session" ? route.id : null;
  useEffect(() => {
    if (!tasks) return;
    for (const task of newlyDone(before, tasks)) {
      if (task.id === screenTask || (task.sessionId && task.sessionId === screenChat)) continue;
      if (notify.get(task.projectId) !== "needs_you_and_done") continue;
      toast(task.title, { description: "Done", action: { label: "Open", onClick: () => navigate(taskPath(task.id)) } });
    }
    setBefore(new Map(tasks.map((t) => [t.id, t.state])));
    // Only a change in the tasks raises a toast; moving between screens doesn't.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks]);
  return null;
}

/**
 * The toasts off a phone: a task that starts to wait, and, while some project asks for it, a task that finishes
 * (which reads every task, so it runs only then). Each project can turn them off (Project Settings, Notifications).
 */
export function DeskToasts() {
  const notify = useProjectNotify();
  const wantsDone = useMemo(() => [...notify.values()].includes("needs_you_and_done"), [notify]);
  return (
    <>
      <NeedsYouToasts notify={notify} />
      {wantsDone && <DoneToasts notify={notify} />}
    </>
  );
}

/**
 * The meta line of a phone's needs-you strip: `Question`, `Review · 06 files`, `Monitor · BND-001`, then `· +1`.
 * A question's time left follows it as the strip's own countdown (`· 28:14`), which says it out loud at five
 * minutes and at one (Unicron 33; WCAG 2.2.1).
 */
function stripMeta(task: TaskView, kind: WaitingKind, more: number): string {
  const waiting = task.waiting;
  const plus = more > 0 ? ` · +${more}` : "";
  if (kind === "question") return `Question${plus}`;
  if (kind === "review" && waiting?.kind === "proposal") return `${meta("Review", `${counted(waiting.files.length, "file")}`)}${plus}`;
  if (waiting?.kind === "monitor") return `${meta("Monitor", waiting.code)}${plus}`;
  return `Waiting${plus}`;
}

/** Warpcore's warnings before a question runs out: five minutes, then one (Unicron 33). */
export const ANNOUNCE_AT = [300, 60] as const;

/** A phone's needs-you strip: yellow, never swiped or put away, its text area and its action both open the task. */
export function useNeedsYouStrip(): AccessoryProps | null {
  const top = useTopNeedsYou();
  if (!top) return null;
  const { task, more, kind, left, open } = top;
  const what = kind === "question" ? "has a question for you" : kind === "review" ? "has changes for you to review" : "is held for you to look at";
  return {
    tone: "needs-you",
    meta: stripMeta(task, kind, more),
    countdown: kind === "question" && left !== null ? Math.ceil(left / 1000) : undefined,
    announceAt: kind === "question" ? ANNOUNCE_AT : undefined,
    title: task.title,
    action: { label: ACTION_WORD[kind], onClick: open },
    onOpen: open,
    openLabel: "Open the task",
    announce: more > 0 ? `${task.title} ${what}, and ${more} more ${more === 1 ? "waits" : "wait"}.` : `${task.title} ${what}.`,
  };
}
