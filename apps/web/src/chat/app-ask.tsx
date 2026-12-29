import { useState } from "react";
import { AskRow, Button, Collapsible, CollapsibleContent, CollapsibleTrigger } from "@unicron/ui";
import type { Reply } from "@warpcore/contracts";
import { ApiFailure, api, wordsFor } from "./api";
import type { ReplyAsk } from "./conversation-state";

const ALLOW = "Allow once";
const REFUSE = "Don't allow";

/** What a call sends, one line for each part. A model wrote it, so whatever it wrote is what shows. */
export function sendsLines(sends: string): string[] {
  try {
    const parts: unknown = JSON.parse(sends || "{}");
    if (typeof parts === "object" && parts !== null && !Array.isArray(parts)) return Object.entries(parts).map(([name, value]) => `${name}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
  } catch {
    // Not JSON: shown as it came.
  }
  return [sends];
}

/** Settings › Connectors, Ask first: the reply waits here until the person says. */
export function AppAsk({ reply, ask }: { reply: Reply; ask: ReplyAsk }) {
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lines = sendsLines(ask.sends);
  const choose = (label: string) => {
    setAnswer(label);
    setError(null);
    api.answerAsk(reply, ask.toolCallId, label === ALLOW).catch((err) => {
      setAnswer(null);
      // Answered on another device, or it stopped waiting: the reply's own events say so in a moment.
      setError(err instanceof ApiFailure && err.status === 404 ? "It's no longer waiting." : wordsFor(err));
    });
  };
  return (
    <div data-app-ask="" className="flex flex-col gap-1">
      <AskRow question={`${ask.action} in ${ask.app}?`} source={ask.limited ? "This chat read a clear risk" : undefined} choices={[{ label: ALLOW, recommended: true }, { label: REFUSE }]} answer={answer} onChoose={choose} />
      {lines.length > 0 && (
        <div className="pl-5">
          <Collapsible>
            <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>What it sends</CollapsibleTrigger>
            <CollapsibleContent>
              <ul aria-label="What it sends" className="flex max-h-64 flex-col gap-1 overflow-y-auto pt-1 pointer-fine:fade-y">
                {lines.map((line, i) => (
                  <li key={i} className="type-meta whitespace-pre-wrap break-words text-text-secondary">
                    {line}
                  </li>
                ))}
              </ul>
            </CollapsibleContent>
          </Collapsible>
        </div>
      )}
      {error && (
        <p role="alert" className="type-caption text-critical-text">
          {error}
        </p>
      )}
    </div>
  );
}
