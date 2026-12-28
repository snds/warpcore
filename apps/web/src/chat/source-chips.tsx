import { useEffect, useState } from "react";
import { Chip, ChipAction, Icon } from "@unicron/ui";
import type { MessageSource } from "@warpcore/contracts";
import { z } from "zod";
import { navigate } from "../shell/navigation";
import { apiRequest } from "./api";
import { notesPath } from "./route";

const Stale = z.object({ stale: z.array(z.boolean()) });
/** Asked once per message while the app is open: a note that changes later shows on the next load. */
const staleness = new Map<string, Promise<boolean[] | null>>();

/** `plan.md · lines 3–5`: the file's own name and where in it. */
export function sourceLabel(source: MessageSource): string {
  const name = source.path.split("/").at(-1) ?? source.path;
  const { from, to } = source.lines;
  return `${source.project ? `${source.project} · ` : ""}${name} · ${from === to ? `line ${from}` : `lines ${from}–${to}`}`;
}

/** Which of a message's sources no longer match their note (TS24). Null until known, or when it can't be told. */
function useStale(messageId: string, sources: MessageSource[] | null): boolean[] | null {
  const [stale, setStale] = useState<boolean[] | null>(null);
  useEffect(() => {
    if (!sources?.length) return;
    let asked = staleness.get(messageId);
    if (!asked) {
      asked = apiRequest(Stale, "/brain/stale", { citations: sources }).then(
        (r) => r.stale,
        () => null,
      );
      staleness.set(messageId, asked);
    }
    let live = true;
    void asked.then((found) => live && setStale(found));
    return () => {
      live = false;
    };
  }, [messageId, sources]);
  return stale;
}

/**
 * The notes a reply was given (T2.6), one chip each under it. A chip opens its note at the cited lines. One whose
 * note has changed since says so in words, not only by look.
 */
export function SourceChips({ messageId, sources }: { messageId: string; sources: MessageSource[] | null }) {
  const stale = useStale(messageId, sources);
  if (!sources?.length) return null;
  return (
    <ul aria-label="Sources" className="flex flex-wrap gap-2 pt-3">
      {sources.map((source, i) => {
        const label = sourceLabel(source);
        const changed = stale?.[i] === true;
        return (
          <li key={`${source.itemId}:${source.lines.from}`} data-source={source.itemId} data-stale={changed || undefined}>
            <Chip variant="outline">
              <ChipAction
                aria-label={`Open ${source.project ? `${source.project}: ` : ""}${source.path}, ${label.split(" · ").at(-1)}${changed ? ", changed since" : ""}`}
                onClick={() => navigate(notesPath(source.projectId ?? "me", { item: source.itemId, lines: source.lines }))}
              >
                <Icon name="notebook" />
                <span>{label}</span>
                {changed && <span className="text-muted-foreground">· changed since</span>}
              </ChipAction>
            </Chip>
          </li>
        );
      })}
    </ul>
  );
}
