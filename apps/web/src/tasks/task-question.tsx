import { useEffect, useRef, useState } from "react";
import { AGENT_PROMPT_MAX_BUTTON_LABEL, AGENT_PROMPT_REPLY, AgentPrompt, type AgentPromptOption } from "@unicron/ui";
import type { AskChoice } from "@warpcore/contracts";
import { countdown } from "../shell/format";

/**
 * A run's question (Warpcore U-13), in Unicron's AgentPrompt in the needs-you look: the time left
 * before the server denies by itself, the safe answer solid and first, and a reply field for a
 * question that isn't yes-or-no. Warpcore maps the answers, counts the time and says it.
 */
export type PromptAnswer = { how: "once" } | { how: "always" } | { how: "deny" } | { how: "reply"; text: string };

export const PROMPT_COPY = {
  once: "Allow once",
  always: (scope: string) => (`Always for ${scope}`.length <= AGENT_PROMPT_MAX_BUTTON_LABEL ? `Always for ${scope}` : "Always for this project"),
  deny: "Deny",
  reply: "Reply",
};

/**
 * Deny first: it is the solid answer and takes focus (cross-app decisions §2). Keys go by meaning,
 * wherever an option sits: Y allows once, N denies, 3 allows always. Always is a standing grant, so
 * its key answers only while focus is inside the question.
 */
const permissionOptions = (scope: string): AgentPromptOption[] => [
  { id: "deny", label: PROMPT_COPY.deny, safe: true, key: "n" },
  { id: "once", label: PROMPT_COPY.once, key: "y" },
  { id: "always", label: PROMPT_COPY.always(scope), key: "3", standing: true },
];
const OPEN: AgentPromptOption[] = [{ id: "deny", label: PROMPT_COPY.deny, key: "n" }];

const MINUTE = 60_000;

/** What a screen reader hears of the time left: on arrival, at 5 minutes and at 1, never every second. */
export function timeLeftWords(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / MINUTE));
  return ms < MINUTE ? "Under a minute to answer before it denies." : `${minutes} ${minutes === 1 ? "minute" : "minutes"} to answer before it denies.`;
}

/** The time left, a second at a time, from what the server said was left when its answer arrived. */
function useTimeLeft(expiresAt: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= expiresAt) clearInterval(timer);
    }, 1_000);
    return () => clearInterval(timer);
  }, [expiresAt]);
  return Math.max(0, expiresAt - now);
}

/** Offered answers as the prompt's options, numbered 1 to 4 by key; Deny stays the way out. */
const offeredOptions = (choices: readonly AskChoice[]): AgentPromptOption[] => [
  ...choices.map((c, i) => ({ id: `choice:${i}`, label: c.label, key: String(i + 1) })),
  ...OPEN,
];

export function TaskQuestion({
  question,
  permission,
  choices = [],
  expiresInMs,
  scope,
  more,
  busy = false,
  listen = true,
  onAnswer,
}: {
  question: string;
  /** The answers the task offered (structured asks): each answers in one press, as a reply in its words. */
  choices?: readonly AskChoice[];
  /** Yes or no: allow and deny answer it. Otherwise it takes a reply, and deny still declines. */
  permission: boolean;
  /** What the server said was left; the countdown runs on this device's clock from there. */
  expiresInMs: number;
  /** What "always" covers, such as a project's name. */
  scope: string;
  /** How many other things wait: `· +1` after the overline. */
  more?: number;
  busy?: boolean;
  /** Only the first question on screen hears Y, N and 3. */
  listen?: boolean;
  onAnswer: (answer: PromptAnswer) => void;
}) {
  const [expiresAt] = useState(() => Date.now() + expiresInMs);
  const left = useTimeLeft(expiresAt);
  const [answered, setAnswered] = useState<string | undefined>(undefined);
  // The server denies when time runs out; the question goes quiet here until its next look takes it away.
  const timedOut = left === 0;

  // A failed answer can be given again: the prompt opens back up once the request settles.
  useEffect(() => {
    if (!busy) setAnswered(undefined);
  }, [busy]);

  // Said once on arrival, then at 5 minutes and at 1 minute left.
  const [said, setSaid] = useState(() => timeLeftWords(expiresInMs));
  const passed = useRef({ five: expiresInMs <= 5 * MINUTE, one: expiresInMs <= MINUTE });
  useEffect(() => {
    if (!passed.current.five && left <= 5 * MINUTE && left > 0) {
      passed.current.five = true;
      setSaid(timeLeftWords(left));
    }
    if (!passed.current.one && left <= MINUTE && left > 0) {
      passed.current.one = passed.current.five = true;
      setSaid(timeLeftWords(left));
    }
  }, [left]);

  const answer = (id: string, text?: string) => {
    if (busy || answered !== undefined || timedOut) return;
    setAnswered(id);
    const offered = id.startsWith("choice:") ? choices[Number(id.slice(7))] : undefined;
    if (offered) onAnswer({ how: "reply", text: offered.label });
    else if (id === AGENT_PROMPT_REPLY && text) onAnswer({ how: "reply", text });
    else onAnswer(id === "once" ? { how: "once" } : id === "always" ? { how: "always" } : { how: "deny" });
  };

  const time = countdown(left);
  return (
    <AgentPrompt
      data-prompt
      role="group"
      aria-labelledby={undefined}
      aria-label="Question from the task"
      kind={permission ? "permission" : "reply"}
      options={permission ? permissionOptions(scope) : choices.length ? offeredOptions(choices) : OPEN}
      overline={
        <>
          {"Question · "}
          {timedOut ? (
            <span role="timer" aria-label="Timed out">
              timed out
            </span>
          ) : (
            <>
              {"denies in "}
              <span role="timer" aria-label={`Deny in ${time}`}>
                {time}
              </span>
            </>
          )}
        </>
      }
      more={more || undefined}
      answer={answered ?? (timedOut ? "deny" : undefined)}
      pending={busy && answered !== undefined}
      safeAnswer={permission ? "deny" : undefined}
      listen={listen}
      sendLabel={PROMPT_COPY.reply}
      layout="inline"
      onAnswer={answer}
    >
      <span className="whitespace-pre-wrap">{question}</span>
      <span role="status" className="sr-only">
        {timedOut ? "" : said}
      </span>
    </AgentPrompt>
  );
}
