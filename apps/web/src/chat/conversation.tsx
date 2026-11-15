import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { isTaskEnded, type TaskView } from "@warpcore/contracts";
import {
  Accessory,
  Badge,
  Button,
  EmptyState,
  FloatButton,
  FoldPanes,
  Icon,
  Skeleton,
  Spinner,
  Textarea,
  Toggle,
  useAppFrame,
  useViewport,
  type AccessoryProps,
} from "@unicron/ui";
import { openSettings } from "../settings/open-settings";
import { refocusIfLost } from "../shell/focus";
import { LoadingRows } from "../shell/focus-frame";
import { useConversationPanel, useListPanel } from "./panel-state";
import { useNeedsYou } from "../tasks/tasks-state";
import { AliasPicker } from "./alias-picker";
import { useAppStatus, useConversation, type LiveReply } from "./conversation-state";
import { LiveChatMessage, MessageBubble, clock } from "./message-bubble";
import { aliasLabel } from "./auto-alias";
import { usd } from "./provenance";
import { meta } from "../shell/format";
import { openBeside, useRoute } from "../shell/navigation";
import { UNTITLED } from "./title";
import { useChatTasks } from "./context-panel/data";
import { ChatHead } from "./context-panel/head";
import { tasksAmongMessages } from "./context-panel/state";
import { openTaskBeside } from "./context-panel/open-task";
import { TaskRow } from "../tasks/task-row";
import { taskPath } from "./route";

/** How long the composer takes to move down from the center. */
const SETTLE_MS = 220;

/** A task here waits on the person. */
const ATTENTION = { kind: "attention" } as const;

function ConversationHeader() {
  const { session, startNew } = useConversation();
  const list = useListPanel();
  const panel = useConversationPanel();
  // Beside the list and the panel, and at medium width, the chat workspace's head (Warpcore U-09).
  // Where the list is a sheet (a phone, a short screen, a fold) today's bar stays until slice B4.
  if (list.mode !== "sheet") return <ChatHead />;
  return <PhoneHeader session={session} startNew={startNew} list={list} panel={panel} />;
}

function PhoneHeader({ session, startNew, list, panel }: { session: ReturnType<typeof useConversation>["session"]; startNew: () => void; list: ReturnType<typeof useListPanel>; panel: ReturnType<typeof useConversationPanel> }) {
  const offerPanel = session !== null && panel.placement !== "fold" && !(panel.placement === "beside" && panel.open);
  const waiting = useNeedsYou().sessions;
  const waitingHere = session !== null && (waiting ? waiting.has(session.id) : session.needsYou);
  // At medium width the conversation has the one column: the list is a screen of its own, the panel
  // a sheet, and the two ways to them are float buttons at the end of the head.
  const alone = list.mode === "pushed";
  return (
    <div className="flex min-h-12 shrink-0 items-center gap-2 border-b px-3 py-2 short:min-h-0 short:py-1 frame-minimal:hidden">
      {!alone && !(list.mode === "pinned" && list.open) && (
        <Button variant="ghost" size="icon" aria-label="Show chats" aria-expanded={list.open} onClick={list.toggle}>
          <Icon name="side-panel--open" />
        </Button>
      )}
      <h3 className="min-w-0 flex-1 truncate text-sm font-medium">{session ? session.title ?? UNTITLED : "New conversation"}</h3>
      {session?.partition === "work" && <Badge variant="outline">Work</Badge>}
      {alone && <FloatButton icon="chat" label="Show chats" onClick={list.show} />}
      {offerPanel && alone && (
        <FloatButton
          icon="open-panel--right"
          label="Show context"
          aria-expanded={panel.open}
          mark={waitingHere ? { square: true, tone: "needs-you", label: "a task needs you" } : undefined}
          onClick={() => panel.setOpen(true)}
        />
      )}
      {offerPanel && !alone && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Show context"
          aria-expanded={panel.open}
          indicator={waitingHere ? ATTENTION : undefined}
          onClick={() => panel.setOpen(true)}
        >
          <Icon name="open-panel--right" />
        </Button>
      )}
      {list.mode === "sheet" && (
        <Button variant="ghost" size="icon" aria-label="New conversation" onClick={startNew}>
          <Icon name="add" />
        </Button>
      )}
    </div>
  );
}

/**
 * A task of this chat that ended while the chat was open (U-04, chat workspace 04): `Finished 14:26
 * // $0.61` and its title. Gone once opened or put away, and when another chat opens.
 */
function useFinishedHere(): AccessoryProps | null {
  const { session } = useConversation();
  const { tasks } = useChatTasks();
  const seen = useRef<{ chat: string | undefined; states: Map<string, TaskView["state"]> }>({ chat: undefined, states: new Map() });
  const [ended, setEnded] = useState<TaskView | null>(null);
  const chat = session?.id;
  useEffect(() => {
    if (!tasks) return;
    const was = seen.current.chat === chat ? seen.current.states : null;
    // What had ended before this chat was looked at is no news.
    const done = was ? tasks.filter((t) => isTaskEnded(t.state) && was.has(t.id) && !isTaskEnded(was.get(t.id)!)) : [];
    seen.current = { chat, states: new Map(tasks.map((t) => [t.id, t.state])) };
    if (done.length) setEnded(done.at(-1)!);
  }, [chat, tasks]);
  if (!ended || ended.sessionId !== chat) return null;
  const word = ended.state === "done" ? "Finished" : ended.state === "failed" ? "Failed" : "Stopped";
  const open = () => {
    setEnded(null);
    openBeside("task", ended.id);
  };
  return {
    tone: "live",
    meta: meta(`${word} ${clock(ended.updatedAt)}`, ended.spentUsd !== null && usd(ended.spentUsd)),
    title: ended.title,
    action: { label: "Open task", onClick: open, icon: "arrow--right" },
    onOpen: open,
    openLabel: "Open task",
    onDismiss: () => setEnded(null),
    announce: `${ended.title}: ${word.toLowerCase()}.`,
  };
}

/**
 * The chat's own strip, above the composer on desktop and at medium width (U-04, departure 6.4.3):
 * new activity in another chat, else a task of this one that just ended. One at a time, in the
 * shell's order. On a phone the shell's strip says these, so the phone never shows two notices.
 */
function useChatStrip(): AccessoryProps | null {
  const { elsewhere, open, dismissElsewhere } = useConversation();
  const finished = useFinishedHere();
  const { phone } = useAppFrame();
  if (phone) return null;
  if (elsewhere) {
    const title = elsewhere.title ?? UNTITLED;
    const go = () => void open(elsewhere.id);
    return {
      tone: "neutral",
      meta: "New activity",
      title,
      action: { label: "Open", onClick: go, icon: "arrow--right" },
      onOpen: go,
      openLabel: "Open that chat",
      onDismiss: dismissElsewhere,
      dismissLabel: "Not now",
      announce: `New activity in ${title}.`,
    };
  }
  return finished;
}

function ChatStrip({ strip, compact }: { strip: AccessoryProps; compact?: boolean }) {
  return (
    <Accessory
      role="status"
      compact={compact}
      tone={strip.tone}
      meta={strip.meta}
      title={strip.title}
      action={strip.action}
      onOpen={strip.onOpen}
      openLabel={strip.openLabel}
      onDismiss={strip.onDismiss}
      dismissLabel={strip.dismissLabel}
      announce={strip.announce}
    />
  );
}

/**
 * A chat's tasks in its stream, at the moment each was made: the task's row, live while it runs. A
 * plain press opens it beside the chat (until the pane exists, at `/tasks/<id>`).
 */
function InlineTasks({ tasks }: { tasks: TaskView[] }) {
  return (
    <div role="list" aria-label="Tasks in this chat" className="flex flex-col" onClick={openTaskBeside}>
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} href={taskPath(task.id)} />
      ))}
    </div>
  );
}

/** A reply being written (U-07): waiting, thinking, writing or stopping, after the orb, in the live colour. */
function LiveMessage({ live, stopping }: { live: LiveReply; stopping: boolean }) {
  const route = live.route;
  const phase = stopping ? "stopping" : !route ? "waiting" : live.text === "" ? "thinking" : "writing";
  const orb = phase === "waiting" ? "queued" : phase === "thinking" ? "thinking" : "working";
  const provenance = route
    ? { alias: route.alias, model: route.model, routing: route.routing, inputTokens: null, outputTokens: null, costUsd: null }
    : { alias: null, model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null };
  return (
    <LiveChatMessage provenance={provenance} name={aliasLabel(live.reply.alias)} phase={phase} orb={orb} text={live.text} />
  );
}

/** Opening a chat: three messages' worth of skeleton, a reply, the person's, a reply. */
function OpeningMessages() {
  return (
    <div aria-busy="true" aria-label="Opening the chat" role="group" className="flex min-h-0 flex-1 flex-col gap-5 overflow-hidden p-3">
      <Skeleton variant="row" />
      <div className="w-full max-w-(--c-chat-bubble-max) self-end">
        <Skeleton variant="row" />
      </div>
      <Skeleton variant="row" />
    </div>
  );
}

/**
 * Where the reader was. Rotating or unfolding can rebuild the slots around the list, which shouldn't
 * throw them back to the newest message.
 */
const reading = { session: undefined as string | undefined, top: 0, pinned: true };

/** How near the top reading back starts loading what's before, so it's there before it's needed. */
const EARLIER_PX = 600;
/** Close enough to the end to count as being there. */
const AT_END_PX = 32;
/** A smooth scroll that hasn't arrived by now, because text kept arriving, finishes in one step. */
const SKIP_MS = 700;
const distanceFromEnd = (el: HTMLElement) => el.scrollHeight - el.scrollTop - el.clientHeight;

function MessageList({ stopping }: { stopping: boolean }) {
  const { messages, live, notice: said, signInNeeded, canRetry, retry, session, editLast, earlier, loadEarlier } = useConversation();
  // An expired sign-in is the shell's banner, on every screen (Warpcore U-04): it isn't said twice here.
  const notice = signInNeeded ? null : said;
  // Reading back: the place to hold while older messages arrive above it.
  const anchor = useRef<{ first: string | undefined; fromEnd: number } | null>(null);
  const nearTop = (el: HTMLElement) => {
    if (earlier !== "more" || el.scrollTop > EARLIER_PX) return;
    anchor.current = { first: messages[0]?.id, fromEnd: el.scrollHeight - el.scrollTop };
    void loadEarlier();
  };
  const lastMine = useMemo(() => [...messages].reverse().find((m) => m.role === "user")?.id, [messages]);
  // Nothing finished answers the person's newest message: the line and Try again go under the newest
  // message, theirs or the reply that broke off (U-07).
  const unanswered = canRetry && !signInNeeded ? (messages.at(-1)?.id ?? null) : null;
  const retryButton = useMemo(
    () => (
      <Button variant="secondary" size="sm" onClick={() => void retry()}>
        Try again
      </Button>
    ),
    [retry],
  );
  // This chat's tasks, each where it was made among the messages (chat workspace 01).
  const { tasks } = useChatTasks();
  const placed = useMemo(() => tasksAmongMessages(messages, tasks ?? []), [messages, tasks]);
  const edit = useCallback(() => void editLast(), [editLast]);
  const list = useRef<HTMLDivElement>(null);
  const shownSession = useRef(session?.id);
  // Follows the newest text unless the reader has scrolled up to something else.
  const pinned = useRef(reading.session === session?.id ? reading.pinned : true);
  // On screen as the arrow. `pinned` says what the reader wants; this says what they can see.
  const [atEnd, setAtEnd] = useState(true);
  const skipping = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopSkipping = () => {
    if (skipping.current) clearTimeout(skipping.current);
    skipping.current = null;
  };
  useEffect(() => stopSkipping, []);

  const skipToEnd = () => {
    const el = list.current;
    if (!el) return;
    pinned.current = true;
    setAtEnd(true);
    stopSkipping();
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: reduced ? "auto" : "smooth" });
    // The button is going away, and focus shouldn't go with it.
    el.focus({ preventScroll: true });
    skipping.current = setTimeout(() => {
      skipping.current = null;
      if (list.current && pinned.current) list.current.scrollTop = list.current.scrollHeight;
    }, SKIP_MS);
  };

  useLayoutEffect(() => {
    if (!pinned.current && list.current) list.current.scrollTop = reading.top;
    // Only on arriving: from then on the reader's own scrolling decides.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Older messages arrived above: the one being read stays where it was on screen.
  useLayoutEffect(() => {
    const el = list.current;
    const held = anchor.current;
    if (!el || !held || messages[0]?.id === held.first) return;
    anchor.current = null;
    el.scrollTop = el.scrollHeight - held.fromEnd;
  }, [messages]);

  useLayoutEffect(() => {
    if (shownSession.current !== session?.id) pinned.current = true;
    shownSession.current = session?.id;
    if (pinned.current && list.current && !skipping.current) list.current.scrollTop = list.current.scrollHeight;
    // New text below someone reading further up doesn't fire a scroll, and it's what the arrow is for.
    if (list.current) setAtEnd(distanceFromEnd(list.current) < AT_END_PX);
  }, [messages, live, notice, session?.id, placed]);

  // A keyboard or a rotation changes the list's size, and the newest text should stay in view.
  const hasList = messages.length > 0 || Boolean(live || notice);
  useEffect(() => {
    if (!hasList || !list.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (!list.current) return;
      if (pinned.current && !skipping.current) list.current.scrollTop = list.current.scrollHeight;
      setAtEnd(distanceFromEnd(list.current) < AT_END_PX);
    });
    observer.observe(list.current);
    return () => observer.disconnect();
  }, [hasList]);

  if (messages.length === 0 && !live && !notice) {
    // In the same place as the list below, so a conversation that opens with no messages doesn't jump.
    return <div className="min-h-0 flex-1" />;
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* Scrolls by itself, so a keyboard has to be able to reach it. */}
      <div
        ref={list}
        tabIndex={0}
        role="group"
        aria-label="Messages"
        // The one scroller in the chat. `relative` makes it the box of every screen-reader-only label in the
        // messages: positioned against the wrapper instead, they hung below the list, outside its clip, and gave
        // the phone's column something to scroll. `overscroll-contain` keeps iOS's bounce from carrying on to the page.
        className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-3 outline-none"
        // A finger or wheel during a skip means they've changed their mind.
        onTouchStart={stopSkipping}
        onWheel={stopSkipping}
        onScroll={(e) => {
          const el = e.currentTarget;
          const near = distanceFromEnd(el) < AT_END_PX;
          // Mid-skip the distance says nothing about what the reader wants.
          if (near) stopSkipping();
          if (!skipping.current) {
            pinned.current = near;
            setAtEnd(near);
          }
          Object.assign(reading, { session: session?.id, top: el.scrollTop, pinned: pinned.current });
          nearTop(el);
        }}
      >

        {placed.before.length > 0 && <InlineTasks tasks={placed.before} />}
        {messages.map((message) => (
          <Fragment key={message.id}>
            <MessageBubble
              message={message}
              onEdit={message.id === lastMine ? edit : undefined}
              error={message.id === unanswered ? <span role="alert">{notice ?? "No reply came."}</span> : undefined}
              retry={message.id === unanswered ? retryButton : undefined}
            />
            {placed.after.has(message.id) && <InlineTasks tasks={placed.after.get(message.id)!} />}
          </Fragment>
        ))}
        {live && <LiveMessage live={live} stopping={stopping} />}
        {/* A notice that isn't about an unanswered message: what went wrong with the last thing tried. */}
        {notice && !unanswered && (
          <p role="alert" className="type-caption text-critical-text">
            {notice}
          </p>
        )}
      </div>
      {/* Over the list, not in it, so nothing being read moves while it shows. */}
      {earlier === "loading" && (
        <div className="pointer-events-none absolute top-2 left-1/2 z-10 -translate-x-1/2" role="status">
          <Spinner label="Loading earlier messages" />
        </div>
      )}
      {!atEnd && (
        // 16 above the composer, centred (U-07).
        <div className="absolute bottom-4 left-1/2 z-10 -translate-x-1/2">
          <FloatButton label={live ? "Skip to the reply being written" : "Skip to the latest message"} icon="arrow--down" onClick={skipToEnd} />
        </div>
      )}
    </div>
  );
}

function Composer({ centered, stopping, onStop, strip }: { centered: boolean; stopping: boolean; onStop: () => void; strip: AccessoryProps | null }) {
  const { aliases, aliasChoice, alias, setAlias, draft, setDraft, send, live, session, partition, setPartition, waitingToSend, cancelWaiting, putBack } = useConversation();
  const box = useRef<HTMLTextAreaElement>(null);
  // Unicron's box is as tall as its rows, so a short screen asks for one: the box sits beside its controls there.
  const { short } = useViewport();
  // A message put back to edit: the box takes it, with the caret at the end, ready to change.
  useEffect(() => {
    const el = box.current;
    if (!putBack || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [putBack]);
  // Send turns into Stop and back. Focus on one would be left on nothing, or on a button that's just
  // been disabled, so it goes to the box. Not on arriving: that would open a phone's keyboard unasked.
  const replying = Boolean(live);
  const swapped = useRef({ replying, waitingToSend });
  useEffect(() => {
    if (swapped.current.replying === replying && swapped.current.waitingToSend === waitingToSend) return;
    swapped.current = { replying, waitingToSend };
    const active = document.activeElement;
    const onItsButton = active instanceof HTMLButtonElement && active.form === box.current?.form;
    if (onItsButton) box.current?.focus({ preventScroll: true });
    else refocusIfLost(box.current);
  }, [replying, waitingToSend]);
  // On a touch keyboard, Return makes a new line and the button sends.
  const [enterSends] = useState(() => !window.matchMedia("(pointer: coarse)").matches);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (enterSends && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <form
      className={`flex shrink-0 flex-col gap-2 p-3 short:flex-row short:items-end short:p-2 frame-minimal:flex-row frame-minimal:items-end frame-minimal:p-2 ${centered ? "" : "border-t"}`}
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      {/* On a short screen the chat's strip sits in the composer row, compact (U-04). */}
      {short && strip && (
        <div className="min-w-0 short:max-w-1/3 short:self-stretch">
          <ChatStrip strip={strip} compact />
        </div>
      )}
      {/* A long draft scrolls inside the box rather than pushing the messages away. */}
      <div className="max-h-[var(--c-composer-max-height)] min-w-0 flex-1 overflow-y-auto p-0.5 short:max-h-[var(--c-composer-max-height-short)] frame-minimal:max-h-[var(--c-composer-max-height-short)]">
        <Textarea
          ref={box}
          aria-label="Message"
          placeholder="Message"
          rows={short ? 1 : 2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <AliasPicker aliases={aliases} choice={aliasChoice} value={alias} onChange={setAlias} />
          {/* Set once, when it starts. After that the header says which it is. */}
          {!session && (
            <Toggle variant="outline" size="sm" aria-label="Work conversation" pressed={partition === "work"} onPressedChange={(on) => setPartition(on ? "work" : "personal")}>
              <Icon name="portfolio" data-icon="inline-start" />
              Work
            </Toggle>
          )}
        </div>
        {live ? (
          // Stop for the whole reply; while it stops it keeps its word, busy (U-07).
          <Button type="button" variant="outline" size="sm" loading={stopping} onClick={onStop}>
            <Icon name="stop--filled" data-icon="inline-start" />
            Stop
          </Button>
        ) : waitingToSend ? (
          // Pressing it again changes its mind. The words stay in the box either way.
          <Button type="button" variant="outline" size="sm" aria-label="Waiting to send. Cancel" aria-describedby="send-waiting" onClick={cancelWaiting}>
            <Icon name="time" data-icon="inline-start" />
            Waiting
          </Button>
        ) : (
          <Button type="submit" size="sm" disabled={!draft.trim() || !alias}>
            <Icon name="send--alt" data-icon="inline-start" />
            Send
          </Button>
        )}
      </div>
    </form>
  );
}

/** Why Send hasn't sent. On a phone a tooltip would never show, so it's said where the box is. */
function SendWaiting() {
  const { waitingToSend } = useConversation();
  if (!waitingToSend) return null;
  return (
    <p id="send-waiting" className="flex items-center gap-1 px-3 text-xs text-muted-foreground">
      <Icon name="cloud--offline" />
      Sends when you're back online.
    </p>
  );
}

export function Conversation() {
  const { status, aliases, live, session, messages, notice, missing, takingBack, stop, startNew } = useConversation();
  const route = useRoute();
  const strip = useChatStrip();
  const { online } = useAppStatus();
  const { short } = useViewport();
  // Stop pressed for this reply: it says so until the reply ends, or until stopping failed and said why.
  const [stoppedReply, setStoppedReply] = useState<string | null>(null);
  const stopping = Boolean(live && (takingBack || (stoppedReply === live.reply.id && !notice)));
  const onStop = useCallback(() => {
    if (!live) return;
    setStoppedReply(live.reply.id);
    void stop();
  }, [live, stop]);
  // Announces the end of a reply, rather than reading out every token as it arrives.
  const announcement = useRef("");
  const wasLive = useRef(false);
  const { putBack } = useConversation();
  const lastPutBack = useRef(putBack);
  if (putBack !== lastPutBack.current) {
    lastPutBack.current = putBack;
    announcement.current = "Your message is back in the box, to edit.";
  } else if (wasLive.current && !live) announcement.current = "Reply finished.";
  else if (live) announcement.current = "";
  wasLive.current = Boolean(live);

  // A new conversation is just the composer, in the middle. It settles at the bottom once there's something to read.
  // On a phone held upright it starts at the bottom, on the bottom row, where the thumb and the keyboard are.
  const { layout } = useAppFrame();
  const fresh = !session && messages.length === 0 && !live && !notice;
  const centered = fresh && layout !== "phone";
  const bottom = useRef<HTMLDivElement>(null);
  const lastTop = useRef<number | null>(null);
  const wasCentered = useRef(centered);
  useLayoutEffect(() => {
    const el = bottom.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    const moved = lastTop.current !== null && wasCentered.current !== centered ? lastTop.current - top : 0;
    wasCentered.current = centered;
    lastTop.current = top;
    if (moved && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      el.animate?.([{ transform: `translateY(${moved}px)` }, { transform: "translateY(0)" }], { duration: SETTLE_MS, easing: "cubic-bezier(0.2, 0, 0, 1)" });
    }
  });

  // Loading is the page head and skeleton rows (States 04). Signed out and nothing loaded close the whole app:
  // the shell shows those (shell/focus-frame.tsx).
  if (status === "loading") return <LoadingRows place="chat" />;
  if (status !== "ready") return null;

  // The address names a chat the server doesn't have (U-07).
  if (missing && route.kind === "session" && route.id === missing) {
    return (
      <div className="flex min-h-0 flex-1 flex-col p-3">
        <EmptyState
          overline="Chat"
          title="This chat isn't here."
          body="It may have been deleted on another device."
          action={
            <Button variant="secondary" onClick={startNew}>
              New chat
            </Button>
          }
        />
      </div>
    );
  }
  // On its way: the address names a chat that hasn't arrived yet.
  // Offline with nothing kept for it, there's nothing on its way: what's showing stays.
  const opening = online && route.kind === "session" && route.id !== session?.id && route.id !== missing;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ConversationHeader />
      {/* On a device folded like a laptop, the messages stand up and the composer lies flat. */}
      <FoldPanes split="rows" className="flex-col">
        {fresh ? (
          // The spacer stays on a short screen, so the composer is still centered. Only the words go.
          <div className="flex min-h-0 flex-1 flex-col justify-end overflow-hidden px-3 pb-3 text-center">
            <p className="font-medium text-balance short:hidden frame-tight:hidden">What's next?</p>
          </div>
        ) : opening ? (
          <OpeningMessages />
        ) : (
          <MessageList stopping={stopping} />
        )}
        <div className={`flex flex-col ${centered ? "flex-1 frame-tight:flex-none" : ""}`}>
          <div ref={bottom} className={`flex w-full flex-col ${centered ? "mx-auto max-w-2xl" : ""}`}>
            {aliases.length === 0 && (
              <p className="flex flex-wrap items-center gap-1 px-3 text-xs text-muted-foreground">
                No models are connected yet.
                <Button variant="link" size="xs" onClick={() => openSettings("providers")}>
                  Connect one
                </Button>
              </p>
            )}
            {strip && !short && (
              <div className="px-3 py-3">
                <ChatStrip strip={strip} />
              </div>
            )}
            <SendWaiting />
            <Composer centered={centered} stopping={stopping} onStop={onStop} strip={strip} />
          </div>
        </div>
      </FoldPanes>
      <p className="sr-only" aria-live="polite">
        {announcement.current}
      </p>
    </div>
  );
}
