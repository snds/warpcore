import { createContext, useContext, type MouseEvent, type ReactNode } from "react";
import { ArtifactCard } from "@unicron/ui";
import { useKeptChat } from "../chat/conversation-state";
import { sessionPath } from "../chat/route";
import { count, meta, counted } from "../shell/format";
import { openBeside, useRoute } from "../shell/navigation";
import { lineCount, pageTitle } from "./html-blocks";
import { artifactOrigin } from "./origin";

/** The part of a Markdown block's syntax tree this reads: `pre > code.language-html`. */
type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: { className?: unknown; dataHtml?: unknown };
  children?: HastNode[];
};

function text(node: HastNode): string {
  return node.type === "text" ? (node.value ?? "") : (node.children ?? []).map(text).join("");
}

/** A fenced ```html block's source, or null for any other block. */
export function htmlSource(pre: HastNode | undefined): string | null {
  const code = pre?.children?.find((child) => child.type === "element" && child.tagName === "code");
  const classes = code?.properties?.className;
  if (!code || !Array.isArray(classes) || !classes.includes("language-html")) return null;
  return text(code);
}

/**
 * Which reply the blocks being drawn belong to: its `seq` (for the address of a page beside the
 * chat, `?beside=page:<seq>.<n>`) and whether it is still being written.
 */
export const ReplyBlocks = createContext<{ seq: number | null; writing: boolean }>({ seq: null, writing: false });

/**
 * A fenced ```html block in a reply (Warpcore U-10): an Artifact Card from its first line, so a long
 * page doesn't push the reply's words off the screen. While the reply is written it says
 * `HTML · writing` in the live tone; then `HTML · 124 lines`. It opens the page beside the chat
 * (a pushed screen on a phone). With no artifact host the block stays the code it is.
 */
export function HtmlBlock({ node, children }: { node: HastNode | undefined; children: ReactNode }) {
  const { seq, writing } = useContext(ReplyBlocks);
  const route = useRoute();
  const source = htmlSource(node);
  const n = typeof node?.properties?.dataHtml === "number" ? node.properties.dataHtml : null;
  if (source === null || seq === null || n === null || !artifactOrigin()) return children;
  const at = `${seq}.${n}`;
  const thread = useKeptChat();
  const chat = thread ?? (route.kind === "session" ? route.id : null);
  const shown = route.kind === "session" && (route.thread ?? null) === thread && route.beside?.kind === "page" && route.beside.seq === seq && route.beside.n === n;
  const open = (event: MouseEvent<HTMLElement>) => {
    // A press with a modifier keeps the link's own way: a new tab.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    openBeside("page", at, thread);
  };
  return (
    <div data-testid="html-block" data-opens={`page:${at}`} className="w-full">
      <ArtifactCard
        icon="code"
        title={pageTitle(source)}
        meta={writing ? meta("HTML", "writing") : meta("HTML", `${counted(lineCount(source), "line")}`)}
        state={writing ? "writing" : "ready"}
        // Unicron draws `selected` (the open one) with its meta under 4.5:1 on stone's primary-soft (axe);
        // `aria-current` says it until the card's meta ink is fixed (B5 hand-off, Unicron gap).
        aria-current={shown ? "true" : undefined}
        href={chat ? sessionPath(chat, { kind: "page", seq, n }) : undefined}
        onClick={open}
      />
    </div>
  );
}
