import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import {
  Badge,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  FoldPanes,
  Icon,
  Spinner,
  Textarea,
  Toggle,
  IndicatorMark,
  indicatorLabel,
} from "@unicron/ui";
import { openSettings } from "../settings/open-settings";
import { refocusIfLost } from "../shell/focus";
import { useConversationPanel, useListPanel } from "../shell/list-panel";
import { useNeedsYou } from "../tasks/tasks-state";
import { AliasPicker } from "./alias-picker";
import { useOnline } from "./connection";
import { useConversation, type LiveReply } from "./conversation-state";
import { MessageBubble, ProvenanceLabel } from "./message-bubble";
import { usd } from "./provenance";
import { StreamingText } from "./streaming-text";
import { UNTITLED } from "./title";

/** How long the composer takes to move down from the center. */
const SETTLE_MS = 220;

function Notice({ icon, title, description, children }: { icon: ComponentProps<typeof Icon>["name"]; title: string; description: string; children?: ReactNode }) {
  return (
    // Scrolls by itself on a short screen, rather than pushing the bars around it off the page.
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon name={icon} />
          </EmptyMedia>
          <EmptyTitle>{title}</EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        {children}
      </Empty>
    </div>
  );
}

/**
 * Installed to a home screen, the app has no browser controls to reload with. Reloading is also the
 * way back from an expired sign-in: Cloudflare Access only answers a whole-page request with its form.
 */
const reload = () => window.location.reload();

/** Quiet until today's spend nears the cap. */
function SpendFigure() {
  const { messages, spend } = useConversation();
  const sessionCost = useMemo(() => messages.reduce((sum, m) => sum + Number(m.costUsd ?? 0), 0), [messages]);
  if (spend?.warning) {
    const paused = spend.state === "paused";
    return (
      <span className="flex shrink-0 items-center gap-1">
        {paused ? (
          <Badge variant="destructive">
            Paused · {usd(spend.todayUsd)} of {usd(spend.capUsd)} today
          </Badge>
        ) : (
          <span className="rounded-md bg-warning px-2 py-0.5 text-xs font-medium text-warning-foreground">
            {usd(spend.todayUsd)} of {usd(spend.capUsd)} today
          </span>
        )}
        <Button variant="ghost" size="icon-sm" aria-label="Spend settings" onClick={() => openSettings("spend")}>
          <Icon name="tune" />
        </Button>
      </span>
    );
  }
  return <span className="shrink-0 text-xs text-muted-foreground">{usd(sessionCost)}</span>;
}

/** The one sign of being offline: there from the moment nothing arrives, gone when something does. */
function OfflineMark() {
  const online = useOnline();
  if (online) return null;
  return (
    <span className="flex shrink-0">
      <Badge variant="outline">
        <Icon name="cloud_off" data-icon="inline-start" />
        <span>Offline</span>
      </Badge>
    </span>
  );
}

/** A task here waits on the person. */
const ATTENTION = { kind: "attention" } as const;

function ConversationHeader() {
  const { session, startNew } = useConversation();
  const list = useListPanel();
  const panel = useConversationPanel();
  const offerPanel = session !== null && panel.placement !== "fold" && !(panel.placement === "beside" && panel.open);
  const waiting = useNeedsYou().sessions;
  const waitingHere = session !== null && (waiting ? waiting.has(session.id) : session.needsYou);
  return (
    <div className="flex min-h-12 shrink-0 items-center gap-2 border-b px-3 py-2 short:min-h-0 short:py-1 frame-minimal:hidden">
      {!(list.mode === "pinned" && list.open) && (
        <Button variant="ghost" size="icon" aria-label="Show conversations" aria-expanded={list.open} onClick={list.toggle}>
          <Icon name="left_panel_open" />
        </Button>
      )}
      <h3 className="min-w-0 flex-1 truncate text-sm font-medium">{session ? session.title ?? UNTITLED : "New conversation"}</h3>
      {session?.partition === "work" && <Badge variant="outline">Work</Badge>}
      <OfflineMark />
      <SpendFigure />
      {offerPanel && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={waitingHere ? `Show conversation panel, ${indicatorLabel(ATTENTION)}` : "Show conversation panel"}
          aria-expanded={panel.open}
          data-indicator-host
          onClick={() => panel.setOpen(true)}
        >
          <Icon name="right_panel_open" />
          <IndicatorMark indicator={waitingHere ? ATTENTION : undefined} />
        </Button>
      )}
      {list.mode !== "pinned" && (
        <Button variant="ghost" size="icon" aria-label="New conversation" onClick={startNew}>
          <Icon name="add" />
        </Button>
      )}
    </div>
  );
}

/** A conversation that moved on on another device, when opening it would have interrupted this one. */
function ElsewhereBar() {
  const { elsewhere, open, dismissElsewhere } = useConversation();
  if (!elsewhere) return null;
  return (
    <div role="status" className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted px-3 py-2 text-sm">
      <p className="min-w-0 flex-1 truncate">New activity in {elsewhere.title ?? UNTITLED}</p>
      <Button variant="ghost" size="sm" onClick={dismissElsewhere}>
        Not now
      </Button>
      <Button variant="outline" size="sm" onClick={() => void open(elsewhere.id)}>
        Open
      </Button>
    </div>
  );
}

function LiveMessage({ live }: { live: LiveReply }) {
  const { takingBack } = useConversation();
  const waiting = live.text === "" || takingBack;
  return (
    <div className="flex flex-col gap-1">
      {live.text !== "" && <StreamingText text={live.text} streaming={!takingBack} />}
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {live.route && <ProvenanceLabel alias={live.route.alias} model={live.route.model} routing={live.route.routing} inputTokens={null} outputTokens={null} costUsd={null} />}
        {waiting && (
          <span className="flex items-center gap-1">
            <Spinner />
            {takingBack ? "Stopping" : live.route ? "Thinking" : `Waiting for ${live.reply.alias}`}
          </span>
        )}
      </div>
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

function MessageList() {
  const { messages, live, notice, signInNeeded, canRetry, retry, session, editLast, earlier, loadEarlier } = useConversation();
  // Reading back: the place to hold while older messages arrive above it.
  const anchor = useRef<{ first: string | undefined; fromEnd: number } | null>(null);
  const nearTop = (el: HTMLElement) => {
    if (earlier !== "more" || el.scrollTop > EARLIER_PX) return;
    anchor.current = { first: messages[0]?.id, fromEnd: el.scrollHeight - el.scrollTop };
    void loadEarlier();
  };
  const lastMine = useMemo(() => [...messages].reverse().find((m) => m.role === "user")?.id, [messages]);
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
  }, [messages, live, notice, session?.id]);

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
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3 outline-none"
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

        {messages.map((message) => (
          <MessageBubble key={message.id} message={message} onEdit={message.id === lastMine ? edit : undefined} />
        ))}
        {live && <LiveMessage live={live} />}
        {(notice || canRetry) && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {notice && (
              <p role="alert" className="text-destructive">
                {notice}
              </p>
            )}
            {signInNeeded ? (
              <Button variant="outline" size="sm" onClick={reload}>
                Sign in
              </Button>
            ) : (
              canRetry && (
                <Button variant="outline" size="sm" onClick={() => void retry()}>
                  Try again
                </Button>
              )
            )}
          </div>
        )}
      </div>
      {/* Over the list, not in it, so nothing being read moves while it shows. */}
      {earlier === "loading" && (
        <div className="pointer-events-none absolute top-2 left-1/2 z-10 -translate-x-1/2" role="status">
          <Spinner />
          <span className="sr-only">Loading earlier messages</span>
        </div>
      )}
      {!atEnd && (
        <div className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full shadow-md">
          <Button variant="secondary" size="icon-lg" shape="pill" aria-label={live ? "Skip to the reply being written" : "Skip to the latest message"} onClick={skipToEnd}>
            <Icon name="arrow_downward" />
          </Button>
        </div>
      )}
    </div>
  );
}

function Composer({ centered }: { centered: boolean }) {
  const { aliases, aliasChoice, alias, setAlias, draft, setDraft, send, stop, live, session, partition, setPartition, waitingToSend, cancelWaiting, takingBack, putBack } = useConversation();
  const box = useRef<HTMLTextAreaElement>(null);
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
      {/* The box grows with its text. A long draft scrolls here rather than pushing the messages away. */}
      <div className="max-h-[var(--c-composer-max-height)] min-w-0 flex-1 overflow-y-auto p-0.5 short:max-h-[var(--c-composer-max-height-short)] frame-minimal:max-h-[var(--c-composer-max-height-short)]">
        <Textarea
          ref={box}
          aria-label="Message"
          placeholder="Message"
          rows={2}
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
              <Icon name="work" data-icon="inline-start" />
              Work
            </Toggle>
          )}
        </div>
        {live ? (
          <Button type="button" variant="outline" size="sm" disabled={takingBack} onClick={() => void stop()}>
            <Icon name="stop" data-icon="inline-start" />
            {takingBack ? "Stopping" : "Stop"}
          </Button>
        ) : waitingToSend ? (
          // Pressing it again changes its mind. The words stay in the box either way.
          <Button type="button" variant="outline" size="sm" aria-label="Waiting to send. Cancel" aria-describedby="send-waiting" onClick={cancelWaiting}>
            <Icon name="schedule_send" data-icon="inline-start" />
            Waiting
          </Button>
        ) : (
          <Button type="submit" size="sm" disabled={!draft.trim() || !alias}>
            <Icon name="send" data-icon="inline-start" />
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
      <Icon name="cloud_off" />
      Sends when you're back online.
    </p>
  );
}

/** Says out loud what the mark shows: going offline, and coming back. */
function ConnectionAnnouncer() {
  const online = useOnline();
  const was = useRef(online);
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (was.current === online) return;
    was.current = online;
    setSaid(online ? "Back online." : "You're offline. Your draft is kept.");
  }, [online]);
  return (
    <p className="sr-only" role="status">
      {said}
    </p>
  );
}

export function Conversation() {
  const { status, aliases, live, session, messages, notice } = useConversation();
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
  const centered = !session && messages.length === 0 && !live && !notice;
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

  if (status === "loading") return <Notice icon="forum" title="Conversation" description="Loading." />;
  if (status === "signed-out") {
    return (
      <Notice icon="lock" title="Conversation" description="Sign in through Cloudflare Access to see your conversations.">
        <Button variant="outline" onClick={reload}>
          Sign in
        </Button>
      </Notice>
    );
  }
  if (status === "failed") {
    return (
      <Notice icon="cloud_off" title="Conversation" description="Your conversations couldn't be loaded. Check your connection, or you may need to sign in again.">
        <Button variant="outline" onClick={reload}>
          Reload
        </Button>
      </Notice>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ConversationHeader />
      <ElsewhereBar />
      {/* On a device folded like a laptop, the messages stand up and the composer lies flat. */}
      <FoldPanes split="rows" className="flex-col">
        {centered ? (
          // The spacer stays on a short screen, so the composer is still centered. Only the words go.
          <div className="flex min-h-0 flex-1 flex-col justify-end overflow-hidden px-3 pb-3 text-center">
            <p className="font-medium text-balance short:hidden frame-tight:hidden">What's next?</p>
          </div>
        ) : (
          <MessageList />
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
            <SendWaiting />
            <Composer centered={centered} />
          </div>
        </div>
      </FoldPanes>
      <p className="sr-only" aria-live="polite">
        {announcement.current}
      </p>
      <ConnectionAnnouncer />
    </div>
  );
}
