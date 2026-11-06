import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import {
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  FoldPanes,
  Icon,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Textarea,
} from "@unicron/ui";
import { AliasPicker } from "./alias-picker";
import { useConversation, type LiveReply } from "./conversation-state";
import { MessageBubble, ProvenanceLabel } from "./message-bubble";
import { usd } from "./provenance";
import { StreamingText } from "./streaming-text";

const UNTITLED = "Untitled conversation";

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
function SpendLabel() {
  const { messages, spend } = useConversation();
  const sessionCost = useMemo(() => messages.reduce((sum, m) => sum + Number(m.costUsd ?? 0), 0), [messages]);
  if (spend?.warning) {
    return (
      <span className="shrink-0 rounded-md bg-warning px-2 py-0.5 text-xs font-medium text-warning-foreground">
        {usd(spend.todayUsd)} of {usd(spend.capUsd)} today
      </span>
    );
  }
  return <span className="shrink-0 text-xs text-muted-foreground">{usd(sessionCost)}</span>;
}

function ConversationHeader() {
  const { sessions, session, open, startNew } = useConversation();
  // Base UI shows the value itself in the closed trigger unless it has the labels.
  const items = sessions.map((s) => ({ value: s.id, label: s.title ?? UNTITLED }));
  return (
    <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2 short:py-1 frame-minimal:hidden">
      <div className="min-w-0 flex-1 *:w-full">
        <Select items={items} value={session?.id ?? null} onValueChange={(id: unknown) => typeof id === "string" && void open(id)}>
          <SelectTrigger aria-label="Conversation" size="sm">
            <SelectValue placeholder="New conversation" />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <SpendLabel />
      <Button variant="ghost" size="icon" aria-label="New conversation" onClick={startNew}>
        <Icon name="add" />
      </Button>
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
  const waiting = live.text === "";
  return (
    <div className="flex flex-col gap-1">
      {!waiting && <StreamingText text={live.text} streaming />}
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {live.route && <ProvenanceLabel alias={live.route.alias} model={live.route.model} routing={live.route.routing} inputTokens={null} outputTokens={null} costUsd={null} />}
        {waiting && (
          <span className="flex items-center gap-1">
            <Spinner />
            {live.route ? "Thinking" : `Waiting for ${live.reply.alias}`}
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

function MessageList() {
  const { messages, live, notice, signInNeeded, canRetry, retry, session } = useConversation();
  const list = useRef<HTMLDivElement>(null);
  const shownSession = useRef(session?.id);
  // Follows the newest text unless the reader has scrolled up to something else.
  const pinned = useRef(reading.session === session?.id ? reading.pinned : true);

  useLayoutEffect(() => {
    if (!pinned.current && list.current) list.current.scrollTop = reading.top;
    // Only on arriving: from then on the reader's own scrolling decides.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    if (shownSession.current !== session?.id) pinned.current = true;
    shownSession.current = session?.id;
    if (pinned.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages, live, notice, session?.id]);

  // A keyboard or a rotation changes the list's size, and the newest text should stay in view.
  const hasList = messages.length > 0 || Boolean(live || notice);
  useEffect(() => {
    if (!hasList || !list.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (pinned.current && list.current) list.current.scrollTop = list.current.scrollHeight;
    });
    observer.observe(list.current);
    return () => observer.disconnect();
  }, [hasList]);

  if (messages.length === 0 && !live && !notice) {
    return <Notice icon="forum" title="Start a conversation" description="Choose an alias below and send a message. It runs on your own models first." />;
  }

  return (
    // Scrolls by itself, so a keyboard has to be able to reach it.
    <div
      ref={list}
      tabIndex={0}
      role="group"
      aria-label="Messages"
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3"
      onScroll={(e) => {
        const el = e.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
        Object.assign(reading, { session: session?.id, top: el.scrollTop, pinned: pinned.current });
      }}
    >
      {messages.map((message) => (
        <MessageBubble key={message.id} message={message} />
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
  );
}

function Composer() {
  const { aliases, alias, setAlias, draft, setDraft, send, stop, live } = useConversation();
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
      className="flex shrink-0 flex-col gap-2 border-t p-3 short:flex-row short:items-end short:p-2 frame-minimal:flex-row frame-minimal:items-end frame-minimal:p-2"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      {/* The box grows with its text. A long draft scrolls here rather than pushing the messages away. */}
      <div className="max-h-[var(--c-composer-max-height)] min-w-0 flex-1 overflow-y-auto p-0.5 short:max-h-[var(--c-composer-max-height-short)] frame-minimal:max-h-[var(--c-composer-max-height-short)]">
        <Textarea
          aria-label="Message"
          placeholder="Message"
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2">
        <AliasPicker aliases={aliases} value={alias} onChange={setAlias} />
        {live ? (
          <Button type="button" variant="outline" size="sm" onClick={() => void stop()}>
            <Icon name="stop" data-icon="inline-start" />
            Stop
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

export function Conversation() {
  const { status, aliases, live } = useConversation();
  // Announces the end of a reply, rather than reading out every token as it arrives.
  const announcement = useRef("");
  const wasLive = useRef(false);
  if (wasLive.current && !live) announcement.current = "Reply finished.";
  else if (live) announcement.current = "";
  wasLive.current = Boolean(live);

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
        <MessageList />
        <div className="flex flex-col">
          {aliases.length === 0 && <p className="px-3 text-xs text-muted-foreground">No models are connected yet.</p>}
          <Composer />
        </div>
      </FoldPanes>
      <p className="sr-only" aria-live="polite">
        {announcement.current}
      </p>
    </div>
  );
}
