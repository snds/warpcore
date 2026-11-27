import { useState, type RefObject } from "react";
import type { Message } from "@warpcore/contracts";

/** Long chats only: below this many messages the scrollbar says enough. */
export const MINIMAP_AFTER = 12;
const PREVIEW_CHARS = 90;

/** A message's first words, for the preview beside the rail. */
export const previewOf = (message: Message) => {
  const text = message.content.replace(/\s+/g, " ").trim();
  return text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS - 1)}…` : text;
};

/**
 * pi-desktop's message minimap, for long chats on a desktop: a thin rail of ticks along the transcript's edge, one
 * per message (a short tick yours, a long one the reply's). Pointing at the rail previews the message under the
 * pointer; a click goes to it. A pointer aid only, so screen readers and the keyboard skip it: the transcript is
 * theirs to read and move through.
 */
export function MessageMinimap({ messages, list }: { messages: Message[]; list: RefObject<HTMLElement | null> }) {
  const [at, setAt] = useState<number | null>(null);
  if (messages.length < MINIMAP_AFTER) return null;
  const indexFor = (rail: HTMLElement, y: number) => {
    const box = rail.getBoundingClientRect();
    return Math.min(messages.length - 1, Math.max(0, Math.floor(((y - box.top) / Math.max(1, box.height)) * messages.length)));
  };
  const go = (index: number) => {
    const id = messages[index]?.id;
    if (id) list.current?.querySelector(`[data-message-id="${id}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  const shown = at === null ? null : messages[at];
  return (
    <div
      aria-hidden
      data-minimap=""
      className="absolute top-3 right-1 bottom-16 z-10 flex w-3 cursor-pointer flex-col justify-between"
      onMouseMove={(e) => setAt(indexFor(e.currentTarget, e.clientY))}
      onMouseLeave={() => setAt(null)}
      onClick={(e) => go(indexFor(e.currentTarget, e.clientY))}
    >
      {messages.map((m, i) => (
        <span key={m.id} data-tick={m.role} className={`relative h-px self-end rounded-full ${m.role === "user" ? "w-1.5" : "w-3"} ${i === at ? "bg-foreground" : "bg-muted-foreground opacity-50"}`}>
          {/* The preview hangs off the tick it's for, so it follows the pointer down the rail. */}
          {i === at && shown && (
            <span data-minimap-preview="" className="bg-surface-raised rule-box pointer-events-none absolute top-0 right-5 w-60 -translate-y-1/2 rounded p-2 type-caption text-text-body">
              {previewOf(shown)}
            </span>
          )}
        </span>
      ))}
    </div>
  );
}
