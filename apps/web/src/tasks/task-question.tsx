import { useEffect, useState } from "react";
import { AGENT_PROMPT_MAX_BUTTON_LABEL, AgentPrompt, type AgentPromptOption, Button, Icon, Textarea } from "@unicron/ui";

/**
 * A run's question, in Unicron's AgentPrompt. Warpcore adds what the prompt doesn't own yet: a countdown
 * to the safe answer (deny), and a reply box when it isn't a yes-or-no question.
 */
export type PromptAnswer = { how: "once" } | { how: "always" } | { how: "deny" } | { how: "reply"; text: string };

export const PROMPT_COPY = {
  once: "Allow once",
  always: (scope: string) => (`Always for ${scope}`.length <= AGENT_PROMPT_MAX_BUTTON_LABEL ? `Always for ${scope}` : "Always for this project"),
  deny: "Deny",
  reply: "Reply",
  replyLabel: "Your answer",
  safeIn: (time: string) => `Deny in ${time}`,
  safeNow: "Denying",
};

/**
 * Y answers the first option and N the second, so Deny is second: one key can never allow for good.
 * "Always" is the third, answered with 3.
 */
const permissionOptions = (scope: string): AgentPromptOption[] => [
  { id: "once", label: PROMPT_COPY.once },
  { id: "deny", label: PROMPT_COPY.deny },
  { id: "always", label: PROMPT_COPY.always(scope) },
];
const OPEN: AgentPromptOption[] = [{ id: "deny", label: PROMPT_COPY.deny }];

/** "29:59", "0:05". */
export function countdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Ticks down from what the server said was left, by this device's own clock. */
function useRemaining(expiresInMs: number) {
  const [deadline] = useState(() => Date.now() + expiresInMs);
  const [left, setLeft] = useState(expiresInMs);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, deadline - Date.now()));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [deadline]);
  return left;
}

export function TaskQuestion({
  question,
  permission,
  expiresInMs,
  scope,
  busy = false,
  listen = true,
  onAnswer,
}: {
  question: string;
  /** Yes or no: allow and deny answer it. Otherwise it takes a reply, and deny still declines. */
  permission: boolean;
  expiresInMs: number;
  /** What "always" covers, such as a project's name. */
  scope: string;
  busy?: boolean;
  /** Only one prompt on screen hears Y, N and 1-9. */
  listen?: boolean;
  onAnswer: (answer: PromptAnswer) => void;
}) {
  const [text, setText] = useState("");
  const [answered, setAnswered] = useState<string | undefined>(undefined);
  const left = useRemaining(expiresInMs);
  const out = left === 0;
  const disabled = busy || out || answered !== undefined;

  // A failed answer can be given again: the prompt opens back up once the request settles.
  useEffect(() => {
    if (!busy) setAnswered(undefined);
  }, [busy]);

  const answer = (id: string) => {
    if (disabled) return;
    setAnswered(id);
    onAnswer(id === "once" ? { how: "once" } : id === "always" ? { how: "always" } : { how: "deny" });
  };
  const send = () => {
    const trimmed = text.trim();
    if (!trimmed || disabled) return;
    setAnswered("reply");
    onAnswer({ how: "reply", text: trimmed });
  };

  return (
    <div data-prompt className="flex flex-col gap-2">
      <AgentPrompt kind={permission ? "permission" : "choice"} options={permission ? permissionOptions(scope) : OPEN} answer={out ? "deny" : answered} listen={listen} onAnswer={answer}>
        <span className="whitespace-pre-wrap">{question}</span>
      </AgentPrompt>
      {!permission && (
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1 *:w-full">
            <Textarea
              aria-label={PROMPT_COPY.replyLabel}
              placeholder={PROMPT_COPY.replyLabel}
              rows={2}
              maxLength={10_000}
              value={text}
              disabled={disabled}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
            />
          </div>
          <Button size="sm" disabled={disabled || !text.trim()} onClick={send}>
            <Icon name="send" data-icon="inline-start" />
            {PROMPT_COPY.reply}
          </Button>
        </div>
      )}
      <span role="timer" aria-label={out ? PROMPT_COPY.safeNow : PROMPT_COPY.safeIn(countdown(left))} className="flex items-center gap-1 self-end text-xs text-muted-foreground tabular-nums">
        <Icon name="timer" />
        {out ? PROMPT_COPY.safeNow : countdown(left)}
      </span>
    </div>
  );
}
