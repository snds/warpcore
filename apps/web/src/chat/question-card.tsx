import { CONNECTED, questionIn, SIGNED_IN, type Question } from "@warpcore/contracts/question";
import type { Message, Session, ToolCall } from "@warpcore/contracts";
import { AskRow, Badge, Button, Icon, IconButton, Input, ListRow, StatusOrb } from "@unicron/ui";
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useConversation } from "./conversation-state";

const SignInAsk = lazy(() => import("./sign-in-ask").then((m) => ({ default: m.SignInAsk })));
const ConnectAsk = lazy(() => import("./connect-ask").then((m) => ({ default: m.ConnectAsk })));

/** Always the last choice, and always the app's: the model never writes it. */
export const SOMETHING_ELSE = "Something else";
/** Up to this many choices are buttons. More become a list, where each says what it does. */
const BUTTONS = 2;

type CardProps = {
  /** The chat it's asked in. */
  sessionId?: string;
  question: Pick<Question, "question" | "choices" | "recommended" | "signIn" | "connect">;
  onChoose: (label: string) => Promise<unknown> | void;
  /** Where the person's own words are typed: the chat's box. Without it, a field opens in the card and `onSay` gets them. */
  onElse?: () => void;
  onSay?: (words: string) => Promise<unknown> | void;
  /** Answered, and still able to be taken back. */
  answer?: string | null;
  onUndo?: () => void;
  source?: ReactNode;
  openLabel?: string;
  onOpen?: () => void;
  /** A list even for two, since each says where it's from. */
  asList?: boolean;
};

/**
 * A question with its choices (coordination canvas, "Answers"): two are buttons, three to five a list. The list is a
 * Unicron gap: Ask Row draws every choice as a button and has no room for what each one does. So is the field for
 * the person's own words, which Ask Row has no place for, and which Unicron's Input can't draw fully rounded.
 */
export function QuestionCard({ question: { question, choices, recommended, signIn, connect }, sessionId, onChoose, onElse, onSay, answer = null, onUndo, source, openLabel, onOpen, asList = false }: CardProps) {
  const [saying, setSaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  // One press is one answer, however fast the second one comes.
  const once = async (run: () => Promise<unknown> | void) => {
    if (busy) return;
    setBusy(true);
    try {
      await run();
    } finally {
      setBusy(false);
    }
  };
  if (signIn && answer === null)
    return (
      <Suspense fallback={null}>
        <SignInAsk question={question} signIn={signIn} chat={sessionId} source={source} openLabel={openLabel} onOpen={onOpen} onAnswer={(label) => once(() => onChoose(label))} />
      </Suspense>
    );
  if (connect && answer === null)
    return (
      <Suspense fallback={null}>
        <ConnectAsk question={question} ask={connect} chat={sessionId} source={source} openLabel={openLabel} onOpen={onOpen} onAnswer={(label) => once(() => onChoose(label))} />
      </Suspense>
    );
  const other = () => (onElse ? onElse() : setSaying(true));
  const field = saying && answer === null && onSay && <SayField question={question} busy={busy} onSay={(words) => void once(() => onSay(words))} onClose={() => setSaying(false)} />;

  if ((choices.length <= BUTTONS && !asList) || answer !== null)
    return (
      <div data-question="" aria-busy={busy || undefined} className="flex min-w-0 flex-col">
        <AskRow
          question={question}
          source={source}
          choices={[...choices.map(({ label }) => (label === recommended ? { label, recommended: true } : { label })), ...(saying || signIn || connect ? [] : [{ label: SOMETHING_ELSE }])]}
          onChoose={(label) => (label === SOMETHING_ELSE ? other() : void once(() => onChoose(label)))}
          answer={answer}
          onUndo={onUndo}
          openLabel={openLabel}
          onOpen={onOpen}
        />
        {field}
      </div>
    );
  return (
    <div data-question="" role="group" aria-labelledby={titleId} aria-busy={busy || undefined} className="flex min-w-0 flex-col">
      <div className="flex min-w-0 items-start gap-2 p-3">
        <span className="flex h-5 w-3 shrink-0 items-center justify-center">
          <StatusOrb state="needs-you" size="xs" tooltip={false} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p id={titleId} className="type-ui-emphasis text-text-body">
            {question}
          </p>
          {source && <p className="type-caption text-text-secondary">{source}</p>}
        </div>
        {onOpen && <IconButton icon="launch" label={openLabel ?? "Open"} size="icon-sm" onClick={onOpen} />}
      </div>
      <div role="list" aria-label="Choices">
        {choices.map(({ label, what }) => (
          <div key={label} role="listitem" className="rule-t">
            <ListRow size="compact" title={label} detail={what} badge={label === recommended ? <Badge tone="neutral">Recommended</Badge> : undefined} onClick={() => void once(() => onChoose(label))} />
          </div>
        ))}
        {!saying && (
          <div role="listitem" className="rule-t">
            <ListRow size="compact" title={SOMETHING_ELSE} leading={<Icon name="edit" />} onClick={other} />
          </div>
        )}
      </div>
      {field}
    </div>
  );
}

function SayField({ question, busy, onSay, onClose }: { question: string; busy: boolean; onSay: (words: string) => void; onClose: () => void }) {
  const [words, setWords] = useState("");
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <form
      className="flex items-center gap-2 px-3 pb-3 ps-8"
      onSubmit={(event) => {
        event.preventDefault();
        if (words.trim()) onSay(words.trim());
      }}
    >
      <div className="min-w-0 flex-1">
        <Input ref={box} aria-label={`Your answer: ${question}`} value={words} maxLength={2_000} onChange={(event) => setWords(event.target.value)} onKeyDown={(event) => event.key === "Escape" && onClose()} />
      </div>
      <IconButton type="submit" variant="default" icon="arrow--up" size="icon-sm" label="Send" disabled={busy || !words.trim()} />
    </form>
  );
}

const Boxed = ({ children }: { children: ReactNode }) => <div className="rule-box min-w-0 overflow-hidden rounded-lg">{children}</div>;

/** A reply's own question. Open while it's the chat's last word; after that, only what was asked. */
export function QuestionCall({ call, sessionId, open }: { call: ToolCall; sessionId: string; open: boolean }) {
  const { answerQuestion, setAnswering } = useConversation();
  const question = useMemo(() => questionIn([call]), [call]);
  if (!question) return null;
  if (!open) return <p className="pt-2 type-ui-emphasis">{question.question}</p>;
  return (
    <div className="pt-2">
      <Boxed>
        <QuestionCard sessionId={sessionId} question={question} onChoose={(choice) => answerQuestion(sessionId, { callId: question.callId, choice })} onElse={() => setAnswering({ sessionId, callId: question.callId, question: question.question })} />
      </Boxed>
    </div>
  );
}

/** The person's answer, as a line rather than something they typed: what they chose, or what they said instead. */
export function AnswerLine({ how, words, onChange, children }: { how: "chose" | "said"; words: string; onChange?: () => void; children?: ReactNode }) {
  return (
    <div data-answer={how} className="flex min-w-0 flex-wrap items-center gap-2 type-ui text-text-secondary">
      <Icon name="checkmark" size="sm" />
      <span className="min-w-0 wrap-anywhere">{how === "chose" ? (words === SIGNED_IN || words === CONNECTED ? words : `You chose ${words}`) : `You said: ${words}`}</span>
      {onChange && (
        <Button variant="ghost" size="sm" onClick={onChange}>
          Change
        </Button>
      )}
      {children}
    </div>
  );
}

/** A thread's question, under what its project's chat said of it. Answered here, it's answered in the thread. */
export function ThreadQuestion({ message, threads }: { message: Message; threads: readonly Session[] }) {
  const { answerQuestion, setAnswering, given } = useConversation();
  // What was open here, so the answer has a place once the question is gone from the list.
  const [seen, setSeen] = useState<{ callId: string; threadId: string }[]>([]);
  const open = threads.flatMap((it) => (it.question ? [{ ...it.question, threadId: it.id }] : []));
  const fresh = open.filter((it) => !seen.some((was) => was.callId === it.callId));
  if (fresh.length) setSeen([...seen, ...fresh.map(({ callId, threadId }) => ({ callId, threadId }))]);
  return seen.map(({ callId, threadId }) => {
    const answered = given[callId];
    if (answered) return <AnswerLine key={callId} {...answered} />;
    const question = open.find((it) => it.callId === callId);
    return (
      question && (
        <Boxed key={`${message.id}${callId}`}>
          <QuestionCard sessionId={threadId} question={question} onChoose={(choice) => answerQuestion(threadId, { callId, choice })} onElse={() => setAnswering({ sessionId: threadId, callId, question: question.question })} />
        </Boxed>
      )
    );
  });
}
