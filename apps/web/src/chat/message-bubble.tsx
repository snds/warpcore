import { lazy, memo, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { aliasLabel } from "./auto-alias";
import { Button, COPIED_FOR_MS, ChatMessage, Collapsible, CollapsibleContent, CollapsibleTrigger, Icon, IconButton, MetaItem, MetaList, Popover, PopoverContent, PopoverTrigger, type ChatMessageState, type StatusOrbState } from "@unicron/ui";
import { combineOf, isLocalModel, type LineNote, type Message } from "@warpcore/contracts";
import { clockTime, meta } from "../shell/format";
import { useLongPress } from "../shell/long-press";
import { handoffParts } from "./handoff";
import { useContextControls } from "./panel-state";
import { quoteLine, quotedParts, withoutMarks } from "./reply-quote";
import { modelName, usd } from "./provenance";
import { ReplyBlocks } from "../artifacts/html-block";
import { addedExpertsOf, askFormsOf, crewCallsOf, factoryCallOf, goalAddCallOf, goalCallOf, nearMissCallOf, questionCallOf } from "./ask-forms-of";
import { SkillChips } from "./skill-chips";
import { SourceChips } from "./source-chips";
import { ThreadLinks } from "./thread-links";
import { StreamingText } from "./streaming-text";

// The ask form's parts load the first time a reply has one.
const questionParts = () => import("./question-card");
const QuestionCall = lazy(() => questionParts().then((m) => ({ default: m.QuestionCall })));
const AnswerLine = lazy(() => questionParts().then((m) => ({ default: m.AnswerLine })));
const ProjectAsks = lazy(() => import("./project-ask").then((m) => ({ default: m.ProjectAsks })));
const IncomingAsk = lazy(() => import("./project-ask").then((m) => ({ default: m.IncomingAsk })));
const NearMissCard = lazy(() => import("./near-miss-card").then((m) => ({ default: m.NearMissCard })));
const Crew = lazy(() => import("./crew").then((m) => ({ default: m.Crew })));
const ExpertAdded = lazy(() => import("./expert-added").then((m) => ({ default: m.ExpertAdded })));
const SharedGoal = lazy(() => import("./shared-goal").then((m) => ({ default: m.SharedGoal })));
const FactoryCard = lazy(() => import("./factory-card").then((m) => ({ default: m.FactoryCard })));
const AddToGoal = lazy(() => import("./shared-goal").then((m) => ({ default: m.AddToGoal })));
const AskFormCall = lazy(() => import("./ask-form").then((m) => ({ default: m.AskFormCall })));

/** How a reply ended, after its text (Warpcore U-07). */
const ENDED: Partial<Record<Message["status"], string>> = {
  interrupted: "cut off",
  cancelled: "stopped",
};

type Provenance = Pick<Message, "alias" | "model" | "routing" | "inputTokens" | "outputTokens" | "costUsd">;

/** A message's time, in the person's own clock: `7:14 AM` (page review issue 9: plain local times). */
export const clock = (at: string) => clockTime(at);

/** Where the reply's words went: this machine, or a cloud account, and whether as the fallback. */
function routeWords({ model, routing }: Pick<Provenance, "model" | "routing">) {
  if (!model) return routing === "fallback" ? "The fallback" : "Not recorded";
  const where = isLocalModel(model) ? "Your desktop" : "Cloud";
  return routing === "fallback" ? `${where}, as a fallback` : where;
}

/**
 * The one quiet note a reply can carry (page review issue 5): replies have no label, unless the
 * fallback answered. Where the words went, the model, tokens and cost live behind the details button.
 */
export const FALLBACK_NOTE = "Answered by the fallback";

const NUMBER = new Intl.NumberFormat("en-US");

/**
 * Which alias answered, in the meta, as a button: the physical model, the route, the tokens and the
 * cost open in a popover, on hover, on a tap (a phone has no hover) and from a keyboard.
 */
export function AnsweredBy({ alias, model, routing, inputTokens, outputTokens, costUsd }: Provenance & { alias: string }) {
  const name = aliasLabel(alias);
  return (
    <Popover>
      <PopoverTrigger openOnHover render={<Button variant="ghost" size="icon-sm" aria-label={`Answered by ${name}. Show details.`} />}>
        <Icon name="information" />
      </PopoverTrigger>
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

/** The meta of an agent's message: nothing, or the fallback note when the fallback answered. */
export const agentMeta = ({ routing, model }: Pick<Provenance, "routing"> & { model?: string | null }) =>
  routing === "fallback" ? (
    // One quiet line, the info mark and who answered (page review, Thread): never the model line's colour.
    <span data-fallback-note="" className="inline-flex items-center gap-1 text-text-secondary">
      <Icon name="information" size="sm" />
      {model ? `${modelName(model)} answered as a fallback` : FALLBACK_NOTE}
    </span>
  ) : undefined;

/** A reply being written (U-07): the phases, in the meta after the orb. */
export function LiveChatMessage({ provenance, name, phase, orb, text, writingSeq = null, children }: { provenance: Provenance; name: string; phase: string; orb: StatusOrbState; text: string; /** The seq the reply will be kept at, for its pages' addresses. */ writingSeq?: number | null; children?: ReactNode }) {
  return (
    <ChatMessage role="agent" state="streaming" meta={provenance.alias ? agentMeta(provenance) : name} phase={phase} orb={orb}>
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
 * tables, with no label (only a quiet note when the fallback answered) and a details button beside Copy. Reply and Copy on every message with words; Edit on the person's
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
/** `onOpenAsDoc`: this reply can be opened as a doc (a chat that began with Write a doc). */
type AskProps = { onOpenAsDoc?: (message: Message) => void; onAnswer?: (words: string) => Promise<unknown> | void; askFollowedBy?: string };

/** The line of code a message is about, and the way to it. */
function AboutLine({ about }: { about: LineNote }) {
  const { showChanges } = useContextControls();
  return (
    <Button variant="ghost" size="sm" onClick={() => showChanges(about.taskId, about.path)}>
      <Icon name="document" data-icon="inline-start" />
      {`${about.path.split("/").at(-1)}, line ${about.line}`}
    </Button>
  );
}

export const MessageBubble = memo(function MessageBubble(props: { message: Message; onEdit?: () => void; onReply?: (message: Message, selected?: string) => void; onLongPress?: (message: Message) => void; error?: ReactNode; retry?: ReactNode } & AskProps) {
  // Decision 3: on a phone, a long press opens the message's menu as a sheet.
  const { message, onLongPress } = props;
  const press = useLongPress(onLongPress && message.content ? () => onLongPress(message) : undefined);
  const incoming = message.role === "user" && message.threads?.find((it) => it.way === "from" && it.ask);
  if (incoming)
    return (
      <Suspense fallback={null}>
        <IncomingAsk message={message} link={incoming} />
      </Suspense>
    );
  const bubble = message.threads?.length ? (
    <div className="flex flex-col gap-1">
      <ThreadLinks threads={message.threads} way="from" theirs={message.role === "user"} />
      <Bubble {...props} />
      <ThreadLinks threads={message.threads} way="started" />
      {message.threads.some((it) => it.way === "asked") && (
        <Suspense fallback={null}>
          <div className="flex flex-col gap-2 pt-1">
            <ProjectAsks message={message} />
          </div>
        </Suspense>
      )}
    </div>
  ) : (
    <Bubble {...props} />
  );
  return onLongPress ? (
    <div className="contents" {...press}>
      {bubble}
    </div>
  ) : (
    bubble
  );
});

function Bubble({ message, onEdit, onReply, error, retry, onAnswer, askFollowedBy, onOpenAsDoc }: { message: Message; onEdit?: () => void; onReply?: (message: Message, selected?: string) => void; error?: ReactNode; retry?: ReactNode } & AskProps) {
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
  if (message.answered)
    return (
      <div data-message-id={message.id} className="flex flex-col gap-2">
        <Suspense fallback={null}>
          <AnswerLine how={message.answered.how} words={message.content} onChange={onEdit} />
        </Suspense>
        {(error || retry) && (
          <div className="flex flex-col items-start gap-2 type-caption text-critical-text">
            {error}
            {retry}
          </div>
        )}
      </div>
    );
  const asks = questionCallOf(message);
  const near = nearMissCallOf(message);
  const goal = goalCallOf(message);
  const adds = goalAddCallOf(message);
  const factory = factoryCallOf(message);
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
    const combine = combineOf(message.content);
    const go = replied.id ? () => document.querySelector(`[data-message-id="${replied.id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }) : undefined;
    return (
      <ChatMessage
        data-message-id={message.id}
        role="user"
        actionsAt="top"
        // No "You · 2:04 PM" over the person's own words (page review, Thread): the bubble says whose they are.
        meta={undefined}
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
        ) : message.about ? (
          <div className="flex flex-col items-start gap-1">
            <AboutLine about={message.about} />
            {message.content}
          </div>
        ) : combine ? (
          <div className="flex flex-col items-start gap-2">
            {combine.words}
            <SkillChips skills={combine.skills} />
          </div>
        ) : message.threads ? (
          withoutMarks(message.content)
        ) : (
          message.content
        )}
      </ChatMessage>
    );
  }
  const ended = ENDED[message.status];
  return (
    <ChatMessage data-message-id={message.id} role="agent" actionsAt="top" meta={agentMeta(message)}
      endMarks={ended ? [ended] : undefined}
      state={state}
      error={error ?? undefined}
      retry={retry}
      actions={
        copy || message.alias ? (
          <>
            {onOpenAsDoc && message.content && (
              <Button variant="ghost" size="icon-sm" aria-label="Open as a doc" title="Open as a doc" onClick={() => onOpenAsDoc(message)}>
                <Icon name="document" />
              </Button>
            )}
            {copy}
            {message.alias && <AnsweredBy {...message} alias={message.alias} />}
          </>
        ) : undefined
      }
    >
      <ReplyBlocks.Provider value={{ seq: message.seq, writing: false }}>
        <StreamingText text={message.content} />
      </ReplyBlocks.Provider>
      {crewCallsOf(message).map((call) => (
        <Suspense key={call.id} fallback={null}>
          <Crew call={call} ended />
        </Suspense>
      ))}
      {addedExpertsOf(message).map((call) => (
        <Suspense key={call.id} fallback={null}>
          <ExpertAdded call={call} />
        </Suspense>
      ))}
      {goal && (
        <Suspense fallback={null}>
          <SharedGoal call={goal} sessionId={message.sessionId} />
        </Suspense>
      )}
      {adds && (
        <Suspense fallback={null}>
          <AddToGoal call={adds} sessionId={message.sessionId} />
        </Suspense>
      )}
      {factory && (
        <Suspense fallback={null}>
          <FactoryCard call={factory} sessionId={message.sessionId} />
        </Suspense>
      )}
      {askFormsOf(message).map((call) => (
        <Suspense key={call.id} fallback={null}>
          <AskFormCall call={call} open={Boolean(onAnswer)} onAnswer={onAnswer} followedBy={askFollowedBy} />
        </Suspense>
      ))}
      {asks && (
        <Suspense fallback={null}>
          <QuestionCall call={asks} sessionId={message.sessionId} open={Boolean(onAnswer)} />
        </Suspense>
      )}
      {near && (
        <Suspense fallback={null}>
          <NearMissCard call={near} sessionId={message.sessionId} />
        </Suspense>
      )}
      <SourceChips messageId={message.id} sources={message.sources} />
    </ChatMessage>
  );
}
