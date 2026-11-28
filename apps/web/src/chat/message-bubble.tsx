import { lazy, memo, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { aliasLabel } from "./auto-alias";
import { Button, COPIED_FOR_MS, ChatMessage, Collapsible, CollapsibleContent, CollapsibleTrigger, ChatMessageMetaButton, Icon, IconButton, MetaItem, MetaList, Popover, PopoverContent, PopoverTrigger, type ChatMessageState, type StatusOrbState } from "@unicron/ui";
import { isLocalModel, type Message } from "@warpcore/contracts";
import { meta } from "../shell/format";
import { useLongPress } from "../shell/long-press";
import { handoffParts } from "./handoff";
import { quoteLine, quotedParts } from "./reply-quote";
import { modelName, usd } from "./provenance";
import { ReplyBlocks } from "../artifacts/html-block";
import { askFormsOf } from "./ask-forms-of";
import { SourceChips } from "./source-chips";
import { StreamingText } from "./streaming-text";

// The ask form's parts load the first time a reply has one.
const AskFormCall = lazy(() => import("./ask-form").then((m) => ({ default: m.AskFormCall })));

/** How a reply ended, after its text (Warpcore U-07). */
const ENDED: Partial<Record<Message["status"], string>> = {
  interrupted: "cut off",
  cancelled: "stopped",
};

type Provenance = Pick<Message, "alias" | "model" | "routing" | "inputTokens" | "outputTokens" | "costUsd">;

/** A message's time, as the frames draw it: `14:03`. */
export const clock = (at: string) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Where the reply's words went: this machine, or a cloud account, and whether as the fallback. */
function routeWords({ model, routing }: Pick<Provenance, "model" | "routing">) {
  if (!model) return routing === "fallback" ? "The fallback" : "Not recorded";
  const where = isLocalModel(model) ? "Your desktop" : "Cloud";
  return routing === "fallback" ? `${where}, as a fallback` : where;
}

/** `· cloud` when the words left this machine, `· fallback` when the alias fell back. Today's "left your desktop", where the eye is. */
export function routeMarks({ model, routing }: Pick<Provenance, "model" | "routing">) {
  return [model && !isLocalModel(model) && "cloud", routing === "fallback" && "fallback"];
}

const NUMBER = new Intl.NumberFormat("en-US");

/**
 * Which alias answered, in the meta, as a button: the physical model, the route, the tokens and the
 * cost open in a popover, on hover, on a tap (a phone has no hover) and from a keyboard.
 */
export function AnsweredBy({ alias, model, routing, inputTokens, outputTokens, costUsd }: Provenance & { alias: string }) {
  const name = aliasLabel(alias);
  return (
    <Popover>
      <PopoverTrigger openOnHover render={<ChatMessageMetaButton aria-label={`Answered by ${name}. Show details.`} />}>{name}</PopoverTrigger>
      <PopoverContent align="start">
        <MetaList>
          <MetaItem label="Model">
            <span className="break-all">{model ? modelName(model) : "Not recorded"}</span>
          </MetaItem>
          <MetaItem label="Route">{routeWords({ model, routing })}</MetaItem>
          {inputTokens !== null && outputTokens !== null && <MetaItem label="Tokens">{`${NUMBER.format(inputTokens)} in, ${NUMBER.format(outputTokens)} out`}</MetaItem>}
          {costUsd !== null && <MetaItem label="Cost">{usd(Number(costUsd))}</MetaItem>}
        </MetaList>
      </PopoverContent>
    </Popover>
  );
}

/** The meta of an agent's message: `General · 14:03 · cloud`, the alias a button. Facts that aren't known are left out. */
export function agentMeta(provenance: Provenance, at: string | null, ...more: (string | false | null | undefined)[]): ReactNode {
  const rest = meta(at && clock(at), ...more);
  if (!provenance.alias) return rest || undefined;
  return (
    <>
      <AnsweredBy {...provenance} alias={provenance.alias} />
      {rest && ` · ${rest}`}
    </>
  );
}

/** A reply being written (U-07): the phases, in the meta after the orb. */
export function LiveChatMessage({ provenance, name, phase, orb, text, writingSeq = null, children }: { provenance: Provenance; name: string; phase: string; orb: StatusOrbState; text: string; /** The seq the reply will be kept at, for its pages' addresses. */ writingSeq?: number | null; children?: ReactNode }) {
  return (
    <ChatMessage role="agent" state="streaming" meta={provenance.alias ? agentMeta(provenance, null) : name} phase={meta(phase, ...routeMarks(provenance).filter((m) => m === "fallback"))} orb={orb}>
      {text !== "" && (
        <ReplyBlocks.Provider value={{ seq: writingSeq, writing: true }}>
          <StreamingText text={text} />
        </ReplyBlocks.Provider>
      )}
      {children}
    </ChatMessage>
  );
}

/**
 * Copy, as Unicron's CopyButton behaves: a check named "Copied" for 2 s, said once, no toast. A plain
 * ghost Button rather than CopyButton itself: CopyButton's tooltip mounts a Tooltip per message,
 * which made a 200-message chat three times slower to draw (Unicron gap in the B2 hand-off).
 */
function CopyMessage({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), COPIED_FOR_MS);
    return () => clearTimeout(timer);
  }, [state]);
  const copy = () => {
    if (!navigator.clipboard?.writeText) return setState("failed");
    navigator.clipboard.writeText(text).then(
      () => setState("copied"),
      () => setState("failed"),
    );
  };
  const name = state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy" : "Copy message";
  return (
    <>
      <Button variant="ghost" size="icon-sm" aria-label={name} onClick={copy}>
        <Icon name={state === "copied" ? "checkmark" : state === "failed" ? "warning--alt" : "copy"} />
      </Button>
      <span role="status" className="sr-only">
        {state === "idle" ? "" : name}
      </span>
    </>
  );
}

/**
 * One message, on Unicron's ChatMessage (U-07): the person's in a bubble on its side, with
 * `You · 14:02`; a model's across the slot in the response role, because replies hold code and
 * tables, with `General · 14:03 · cloud`. Reply and Copy on every message with words; Edit on the person's
 * last. `error` is the line under the newest message when nothing answered it, with `retry` beside it.
 */
/** The words selected inside the message holding `from`, if any: Reply quotes just those (TH.8). */
function selectedIn(from: Element): string | null {
  const bubble = from.closest('[data-slot="chat-message"]');
  const selection = window.getSelection();
  if (!bubble || !selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!bubble.contains(range.startContainer) || !bubble.contains(range.endContainer)) return null;
  const text = selection.toString().trim();
  return text || null;
}

/** An ask form in a reply can be answered while it's the chat's last word: `onAnswer` is given then. */
type AskProps = { onAnswer?: (words: string) => Promise<void> | void; askFollowedBy?: string };

export const MessageBubble = memo(function MessageBubble(props: { message: Message; onEdit?: () => void; onReply?: (message: Message, selected?: string) => void; onLongPress?: (message: Message) => void; error?: ReactNode; retry?: ReactNode } & AskProps) {
  // Decision 3: on a phone, a long press opens the message's menu as a sheet.
  const { message, onLongPress } = props;
  const press = useLongPress(onLongPress && message.content ? () => onLongPress(message) : undefined);
  const bubble = <Bubble {...props} />;
  return onLongPress ? (
    <div className="contents" {...press}>
      {bubble}
    </div>
  ) : (
    bubble
  );
});

function Bubble({ message, onEdit, onReply, error, retry, onAnswer, askFollowedBy }: { message: Message; onEdit?: () => void; onReply?: (message: Message, selected?: string) => void; error?: ReactNode; retry?: ReactNode } & AskProps) {
  // TH.8: Reply, then Copy, on every message with words. Reply quotes it over the composer.
  const picked = useRef<string | null>(null);
  const [open, setOpen] = useState(false);
  const copy = message.content ? (
    <>
      {onReply && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Reply"
          // Words selected in this message are what's quoted: read before the press can clear them.
          onPointerDown={(event) => (picked.current = selectedIn(event.currentTarget))}
          onClick={(event) => {
            const selected = picked.current ?? selectedIn(event.currentTarget);
            picked.current = null;
            onReply(message, selected ?? undefined);
          }}
        >
          <Icon name="reply" />
        </Button>
      )}
      <CopyMessage text={message.content} />
    </>
  ) : null;
  const state: ChatMessageState = error || retry ? "error" : "done";
  const handoff = message.role === "user" ? handoffParts(message.content) : null;
  if (handoff) {
    // A moved conversation: Warpcore brought it in, so it's not the person's own words and has no Edit.
    return (
      <ChatMessage role="user" meta={meta("Brought in", clock(message.createdAt))} state={state} actions={<CopyMessage text={handoff.body} />}>
        <div className="flex flex-col items-start gap-2">
          {`From “${handoff.title}”`}
          <Collapsible open={open} onOpenChange={setOpen}>
            <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>{open ? "Hide the conversation" : "Show the conversation"}</CollapsibleTrigger>
            <CollapsibleContent>
              <div className="pt-2">{handoff.body}</div>
            </CollapsibleContent>
          </Collapsible>
        </div>
      </ChatMessage>
    );
  }
  if (message.role === "user") {
    // A reply (TH.8) shows what it answers as a quote over its words.
    // Stored as a link since pi-desktop's lesson; older messages carry it pasted, and are read back the same.
    const replied = message.replyTo ? { quote: message.replyTo.excerpt, body: message.content, id: message.replyTo.id } : { ...quotedParts(message.content), id: null };
    const go = replied.id ? () => document.querySelector(`[data-message-id="${replied.id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }) : undefined;
    return (
      <ChatMessage
        data-message-id={message.id}
        role="user"
        meta={meta("You", clock(message.createdAt))}
        state={state}
        error={error ?? undefined}
        retry={retry}
        actions={
          <>
            {onEdit && (
              <Button variant="ghost" size="icon-sm" aria-label="Edit message" onClick={onEdit}>
                <Icon name="edit" />
              </Button>
            )}
            {copy}
          </>
        }
      >
        {replied.quote && replied.body ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-start gap-1">
              <blockquote data-sent-quote="" className="type-caption text-text-secondary rule-l line-clamp-3 min-w-0 flex-1 ps-2">
                {quoteLine(replied.quote)}
              </blockquote>
              {/* The quote leads back to what it answers, where that's still in the chat. */}
              {go && <IconButton icon="arrow--up" size="icon-sm" label="Go to the quoted message" onClick={go} />}
            </div>
            {replied.body}
          </div>
        ) : (
          message.content
        )}
      </ChatMessage>
    );
  }
  const ended = ENDED[message.status];
  return (
    <ChatMessage data-message-id={message.id} role="agent" meta={agentMeta(message, message.createdAt, ...routeMarks(message))} endMarks={ended ? [ended] : undefined} state={state} error={error ?? undefined} retry={retry} actions={copy ?? undefined}>
      <ReplyBlocks.Provider value={{ seq: message.seq, writing: false }}>
        <StreamingText text={message.content} />
      </ReplyBlocks.Provider>
      {askFormsOf(message).map((call) => (
        <Suspense key={call.id} fallback={null}>
          <AskFormCall call={call} open={Boolean(onAnswer)} onAnswer={onAnswer} followedBy={askFollowedBy} />
        </Suspense>
      ))}
      <SourceChips messageId={message.id} sources={message.sources} />
    </ChatMessage>
  );
}
