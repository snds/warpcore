import { memo, useEffect, useState } from "react";
import { aliasLabel } from "./auto-alias";
import { Badge, Button, Icon, Popover, PopoverContent, PopoverTrigger } from "@unicron/ui";
import type { Message } from "@warpcore/contracts";
import { modelName, usd } from "./provenance";
import { StreamingText } from "./streaming-text";

const ENDED: Partial<Record<Message["status"], string>> = {
  interrupted: "Cut off",
  cancelled: "Stopped",
};

type Provenance = Pick<Message, "alias" | "model" | "routing" | "inputTokens" | "outputTokens" | "costUsd">;

/**
 * Which alias ran, always visible; the physical model on hover. A tap opens it too, since a phone
 * has no hover, and so does a keyboard.
 */
export function ProvenanceLabel({ alias, model, routing, inputTokens, outputTokens, costUsd }: Provenance) {
  if (!alias) return null;
  const tokens = inputTokens !== null && outputTokens !== null ? `${inputTokens} in, ${outputTokens} out` : null;
  return (
    <span className="flex items-center gap-1">
      <Popover>
        <PopoverTrigger
          openOnHover
          render={<Button variant="ghost" size="xs" aria-label={`Answered by ${aliasLabel(alias)}. Show details.`} />}
        >
          {aliasLabel(alias)}
        </PopoverTrigger>
        <PopoverContent align="start">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
            <dt className="text-muted-foreground">Model</dt>
            <dd className="break-all">{model ? modelName(model) : "Not recorded"}</dd>
            <dt className="text-muted-foreground">Route</dt>
            <dd>{routing === "fallback" ? "Fallback" : "Primary"}</dd>
            {tokens && (
              <>
                <dt className="text-muted-foreground">Tokens</dt>
                <dd>{tokens}</dd>
              </>
            )}
            {costUsd !== null && (
              <>
                <dt className="text-muted-foreground">Cost</dt>
                <dd>{usd(Number(costUsd))}</dd>
              </>
            )}
          </dl>
        </PopoverContent>
      </Popover>
      {routing === "fallback" && <Badge variant="outline">Fallback</Badge>}
    </span>
  );
}

/** How long the tick stays after copying. */
const COPIED_MS = 1_500;

/** Copies the message as written: markdown for a reply, so pasting it elsewhere keeps its shape. */
function useCopy(text: string) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => {
    navigator.clipboard?.writeText(text).then(
      () => setCopied(true),
      () => {},
    );
  };
  return { copied, label: copied ? "Copied" : "Copy message", icon: copied ? ("check" as const) : ("content_copy" as const), copy };
}

/** Always there on touch. With a mouse it waits for the message, or for a keyboard to reach it. */
const ACTIONS = "flex items-center gap-1 pointer-fine:opacity-0 group-hover/message:opacity-100 focus-within:opacity-100";

/** A person's turn on its own side; a model's across the slot, because replies hold code and tables. */
export const MessageBubble = memo(function MessageBubble({ message, onEdit }: { message: Message; onEdit?: () => void }) {
  const copying = useCopy(message.content);
  const copy = (
    <>
      <Button variant="ghost" size="icon-xs" aria-label={copying.label} onClick={copying.copy}>
        <Icon name={copying.icon} />
      </Button>
      {/* A changed label isn't read out everywhere, so it's said here too. */}
      <span className="sr-only" aria-live="polite">
        {copying.copied ? "Copied" : ""}
      </span>
    </>
  );
  if (message.role === "user") {
    return (
      <div className="group/message flex flex-col items-end gap-1">
        <p className="max-w-[85%] rounded-lg bg-muted px-3 py-2 text-sm break-words whitespace-pre-wrap">{message.content}</p>
        <div className={ACTIONS}>
          {onEdit && (
            <Button variant="ghost" size="icon-xs" aria-label="Edit message" onClick={onEdit}>
              <Icon name="edit" />
            </Button>
          )}
          {copy}
        </div>
      </div>
    );
  }
  const ended = ENDED[message.status];
  return (
    <div className="group/message flex flex-col gap-1">
      <StreamingText text={message.content} />
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <ProvenanceLabel {...provenanceOf(message)} />
        {ended && <span>{ended}</span>}
        {message.content && (
          <div className={ACTIONS}>
            {copy}
          </div>
        )}
      </div>
    </div>
  );
});

function provenanceOf({ alias, model, routing, inputTokens, outputTokens, costUsd }: Message): Provenance {
  return { alias, model, routing, inputTokens, outputTokens, costUsd };
}
