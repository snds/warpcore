import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Button, NeedsYou, type AccessoryProps } from "@unicron/ui";
import type { TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { useAppStatus } from "../chat/conversation-state";
import { useConversationPanel } from "../chat/panel-state";
import { taskPath, type Route } from "../chat/route";
import { useNeedsYou } from "../tasks/tasks-state";
import { count, countdown, meta, counted } from "./format";
import { navigate, useRoute } from "./navigation";
import { useClaimPrimary, usePagePrimaryClaimed } from "./primary";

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

/** `+212 −48` for a proposal's diff, read once it's asked for. Null until known, or when it can't be read. */
function useDiffSize(task: TaskView | null): string | null {
  const id = task?.waiting?.kind === "proposal" ? task.id : null;
  const version = task?.updatedAt;
  const [size, setSize] = useState<{ for: string; text: string } | null>(null);
  useEffect(() => {
    if (!id) return;
    let current = true;
    api.taskDiff(id).then(
      (diff) => {
        if (!current) return;
        let added = 0;
        let removed = 0;
        for (const line of diff.split("\n")) {
          if (line.startsWith("+") && !line.startsWith("+++")) added += 1;
          else if (line.startsWith("-") && !line.startsWith("---")) removed += 1;
        }
        setSize({ for: `${id}:${version}`, text: `+${added} −${removed}` });
      },
      // Unknown, so it isn't said.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [id, version]);
  return size && size.for === `${id}:${version}` ? size.text : null;
}

/** The block's line under its title. */
export function needsYouBody(task: TaskView, left: number | null, diffSize: string | null): string {
  const waiting = task.waiting;
  if (waiting?.kind === "question") return `Denies in ${countdown(left ?? waiting.expiresInMs)}`;
  if (waiting?.kind === "proposal") return meta(`${count(waiting.files.length)} ${waiting.files.length === 1 ? "file" : "files"} changed`, diffSize);
  if (waiting?.kind === "monitor") return meta("Held by the monitor", waiting.code);
  if (waiting?.kind === "result") return "Check the result";
  return "Waiting on you";
}

/**
 * Desktop and medium: the one `NeedsYou` block at the top of the content column, for the task that
 * has waited longest. Its title is the task's, with `· +1` when more wait. It holds one action,
 * solid unless the page holds its own primary, and no dismiss: it goes when the task no longer waits.
 */
export function NeedsYouBlock() {
  // The block sits above the chat and pushes it down, so in a task's own chat it stands down: the thread shows the task.
  // A phone's strip still shows there: the phone has no panel on screen to say it.
  const top = useTopNeedsYou({ skipThisChat: true });
  const diffSize = useDiffSize(top?.kind === "review" ? top.task : null);
  // Its solid action is the screen's one: the top bar's create turns neutral while it shows. A page's own
  // primary (a plan's Start, New task from this one) outranks it: then the block's action is in outline.
  useClaimPrimary(top !== null, "needs-you");
  const pageHolds = usePagePrimaryClaimed();
  if (!top) return null;
  const { task, more, kind, left, open } = top;
  return (
    <NeedsYou
      data-task={task.id}
      title={task.title}
      more={more || undefined}
      body={needsYouBody(task, left, diffSize)}
      action={
        <Button variant={pageHolds ? "needs-you-outline" : "needs-you"} onClick={open}>
          {ACTION_WORD[kind]}
        </Button>
      }
    />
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
