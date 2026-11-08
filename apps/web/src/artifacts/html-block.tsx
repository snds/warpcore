import { useState, type ReactNode } from "react";
import { Icon, ToggleGroup, ToggleGroupItem } from "@unicron/ui";
import { ArtifactFrame } from "./artifact-frame";
import { artifactOrigin } from "./origin";

/** The part of a Markdown block's syntax tree this reads: `pre > code.language-html`. */
type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: { className?: unknown };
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
 * A fenced ```html block: its code as usual, and a switch to see it as a page. The code shows first,
 * because a reply can still be arriving, and so nothing runs until someone asks for it.
 */
export function HtmlBlock({ node, children }: { node: HastNode | undefined; children: ReactNode }) {
  const [view, setView] = useState<"code" | "page">("code");
  const source = htmlSource(node);
  if (source === null || !artifactOrigin()) return children;
  return (
    <div className="mb-2 flex flex-col gap-1 last:mb-0" data-testid="html-block">
      <div className="flex justify-end">
        <ToggleGroup
          aria-label="Show as"
          size="sm"
          value={[view]}
          onValueChange={(next: unknown[]) => {
            if (next[0] === "code" || next[0] === "page") setView(next[0]);
          }}
        >
          <ToggleGroupItem value="code" aria-label="Code">
            <Icon name="code" />
          </ToggleGroupItem>
          <ToggleGroupItem value="page" aria-label="Page">
            <Icon name="visibility" />
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      {view === "code" ? (
        children
      ) : (
        <div className="overflow-hidden rounded-md border">
          <ArtifactFrame html={source} title="Page from this reply" />
        </div>
      )}
    </div>
  );
}
