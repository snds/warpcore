import { useEffect, useState } from "react";
import { AGENT_PROMPT_MAX_BUTTON_LABEL, AGENT_PROMPT_REPLY, AgentPrompt, type AgentPromptOption } from "@unicron/ui";

/**
 * A run's question, in Unicron's AgentPrompt: its countdown to the safe answer (deny), its reply field
 * for a question that isn't yes-or-no, and its sending state. Warpcore only maps the answers.
 */
export type PromptAnswer = { how: "once" } | { how: "always" } | { how: "deny" } | { how: "reply"; text: string };

export const PROMPT_COPY = {
  once: "Allow once",
  always: (scope: string) => (`Always for ${scope}`.length <= AGENT_PROMPT_MAX_BUTTON_LABEL ? `Always for ${scope}` : "Always for this project"),
  deny: "Deny",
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

/** The server denies on its own when time runs out, so the prompt only shows it. */
const serverDecides = () => {};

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
  /** What the server said was left; the countdown runs on this device's clock from there. */
  expiresInMs: number;
  /** What "always" covers, such as a project's name. */
  scope: string;
  busy?: boolean;
  /** Only one prompt on screen hears Y, N and 1-9. */
  listen?: boolean;
  onAnswer: (answer: PromptAnswer) => void;
}) {
  const [expiresAt] = useState(() => Date.now() + expiresInMs);
  const [answered, setAnswered] = useState<string | undefined>(undefined);

  // A failed answer can be given again: the prompt opens back up once the request settles.
  useEffect(() => {
    if (!busy) setAnswered(undefined);
  }, [busy]);

  const answer = (id: string, text?: string) => {
    if (busy || answered !== undefined) return;
    setAnswered(id);
    if (id === AGENT_PROMPT_REPLY && text) onAnswer({ how: "reply", text });
    else onAnswer(id === "once" ? { how: "once" } : id === "always" ? { how: "always" } : { how: "deny" });
  };

  return (
    <AgentPrompt
      data-prompt
      kind={permission ? "permission" : "reply"}
      options={permission ? permissionOptions(scope) : OPEN}
      answer={answered}
      pending={busy && answered !== undefined}
      expiresAt={expiresAt}
      safeAnswer="deny"
      onExpire={serverDecides}
      listen={listen}
      onAnswer={answer}
    >
      <span className="whitespace-pre-wrap">{question}</span>
    </AgentPrompt>
  );
}
