import { useEffect, useId, useState } from "react";
import { Button, Icon, Textarea } from "@unicron/ui";

/**
 * App-extension layer (D17): Warpcore's version of Unicron's coming AgentPrompt (U5). One card shape for
 * every question a run asks, at the point of the run: allow once, always for a named scope, or deny, or
 * a reply when it isn't a yes-or-no question. It counts down to the safe answer, which is deny.
 */
export type PromptAnswer = { how: "once" } | { how: "always" } | { how: "deny" } | { how: "reply"; text: string };

export const PROMPT_COPY = {
  once: "Allow once",
  always: (scope: string) => `Always for ${scope}`,
  deny: "Deny",
  reply: "Reply",
  replyLabel: "Your answer",
  safeIn: (time: string) => `Deny in ${time}`,
  safeNow: "Denying",
};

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

export function AgentPrompt({
  question,
  permission,
  expiresInMs,
  scope,
  busy = false,
  onAnswer,
}: {
  question: string;
  /** Yes or no: allow and deny answer it. Otherwise it takes a reply, and deny still declines. */
  permission: boolean;
  expiresInMs: number;
  /** What "always" covers, such as a project's name. */
  scope: string;
  busy?: boolean;
  onAnswer: (answer: PromptAnswer) => void;
}) {
  const [text, setText] = useState("");
  const left = useRemaining(expiresInMs);
  const questionId = useId();
  const out = left === 0;
  const disabled = busy || out;
  const send = () => {
    const trimmed = text.trim();
    if (trimmed && !disabled) onAnswer({ how: "reply", text: trimmed });
  };

  return (
    <div role="group" aria-labelledby={questionId} data-prompt className="flex flex-col gap-2 rounded-lg border border-warning bg-warning/10 p-3 text-sm">
      <div className="flex items-start gap-2">
        <span className="inline-flex shrink-0 text-warning">
          <Icon name="help" fill />
        </span>
        <p id={questionId} className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere">
          {question}
        </p>
        <span role="timer" aria-label={out ? PROMPT_COPY.safeNow : PROMPT_COPY.safeIn(countdown(left))} className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums">
          <Icon name="timer" />
          {out ? PROMPT_COPY.safeNow : countdown(left)}
        </span>
      </div>

      {!permission && (
        <div className="*:w-full">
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
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {permission ? (
          <>
            <Button variant="outline" size="sm" disabled={disabled} onClick={() => onAnswer({ how: "deny" })}>
              <Icon name="block" data-icon="inline-start" />
              {PROMPT_COPY.deny}
            </Button>
            <Button variant="outline" size="sm" disabled={disabled} onClick={() => onAnswer({ how: "always" })}>
              <Icon name="done_all" data-icon="inline-start" />
              {PROMPT_COPY.always(scope)}
            </Button>
            <Button size="sm" disabled={disabled} onClick={() => onAnswer({ how: "once" })}>
              <Icon name="check" data-icon="inline-start" />
              {PROMPT_COPY.once}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" size="sm" disabled={disabled} onClick={() => onAnswer({ how: "deny" })}>
              <Icon name="block" data-icon="inline-start" />
              {PROMPT_COPY.deny}
            </Button>
            <Button size="sm" disabled={disabled || !text.trim()} onClick={send}>
              <Icon name="send" data-icon="inline-start" />
              {PROMPT_COPY.reply}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
