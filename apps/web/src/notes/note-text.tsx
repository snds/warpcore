import { createContext, useContext, useMemo, useState, type MouseEvent } from "react";
import { AdaptiveDialog, AdaptiveMenu, AdaptiveMenuItem, Button, HoverCard, HoverCardContent, HoverCardTitle, HoverCardTrigger } from "@unicron/ui";
import type { BrainLink, BrainNote } from "@warpcore/contracts";
import { noteName, notePreview, wikiLinks } from "@warpcore/contracts/note-links";
import type { Components } from "react-markdown";
import { notesPath } from "../chat/route";
import { StreamingText } from "../chat/streaming-text";
import { useLongPress } from "../shell/long-press";
import { navigate } from "../shell/navigation";

/** The part of the Markdown tree the link reader touches. */
type MdNode = { type: string; value?: string; children?: MdNode[]; data?: Record<string, unknown> };

/** One `[[link]]` as the text writes it, carried from the reader to the part that draws it. */
type Written = { target: string; at: string | null; words: string };

/** Reads `[[links]]` out of a note's text. Code is its own kind of node, so a link in code is never read. */
function readLinks() {
  const walk = (node: MdNode) => {
    if (!node.children || node.type === "link") return;
    node.children = node.children.flatMap((child): MdNode[] => {
      if (child.type !== "text") {
        walk(child);
        return [child];
      }
      const text = child.value ?? "";
      const out: MdNode[] = [];
      let from = 0;
      for (const link of wikiLinks(text)) {
        if (link.from > from) out.push({ type: "text", value: text.slice(from, link.from) });
        const place = link.heading ?? (link.block ? `^${link.block}` : null);
        const words = link.alias ?? ([noteName(link.target), link.heading].filter(Boolean).join(" › ") || text.slice(link.from, link.to));
        out.push({ type: "noteLink", data: { hName: "span", hProperties: { dataNoteLink: JSON.stringify({ target: link.target, at: place, words } satisfies Written) } } });
        from = link.to;
      }
      if (from === 0) return [child];
      if (from < text.length) out.push({ type: "text", value: text.slice(from) });
      return out;
    });
  };
  return (tree: unknown) => walk(tree as MdNode);
}

type Host = {
  note: BrainNote;
  /** Where each target goes, by the words between the brackets. Null until the brain has said. */
  goes: Map<string, BrainLink["to"]> | null;
  /** The notes this page already holds, for a preview. */
  notes: Map<string, BrainNote>;
  /** Starts a note under a name nothing has yet. Null where notes can only be read. */
  onWrite: ((path: string) => void) | null;
};
const HostContext = createContext<Host | null>(null);

const REMARK = [readLinks];
const ELEMENTS: Components = {
  span: ({ node, children }) => {
    const written = (node?.properties as { dataNoteLink?: string } | undefined)?.dataNoteLink;
    return written ? <NoteLink written={JSON.parse(written) as Written} /> : <span>{children}</span>;
  },
};

/** Where a new note goes for a name nothing has: beside the others, or at the path the link gives. */
const pathFor = (target: string) => `${target.includes("/") ? "" : "notes/"}${target.replace(/\.md$/, "")}.md`;

/** A link that isn't an address, drawn as Prose draws one that is. */
const AS_LINK = "cursor-pointer text-primary-text underline underline-offset-3 hover:text-text-body";
/** One with no note yet: quieter, and dashed, so its look says it before its card does. */
const UNWRITTEN = "cursor-pointer text-text-secondary underline decoration-dashed underline-offset-3 hover:text-text-body";

/**
 * A `[[link]]` in a note. It opens the note, at the heading or block it names; a pointer resting on it, or a finger
 * held on it, shows how that note opens. A name nothing has yet starts that note. A name two notes share asks which,
 * and is never guessed.
 */
function NoteLink({ written }: { written: Written }) {
  const host = useContext(HostContext)!;
  const [peek, setPeek] = useState(false);
  const { target, at, words } = written;
  const to = target === "" ? [{ itemId: host.note.itemId, projectId: host.note.projectId, path: host.note.path }] : host.goes?.get(target);
  const only = to?.length === 1 ? to[0]! : null;
  const press = useLongPress(only ? () => setPeek(true) : undefined);

  if (!to) return <span>{words}</span>;
  const { onWrite } = host;
  if (to.length === 0 && !onWrite) return <span>{words}</span>;
  if (to.length === 0)
    return (
      <HoverCard>
        <HoverCardTrigger render={<button type="button" data-link="unwritten" className={UNWRITTEN} aria-label={`${words}, no note yet. Write it`} onClick={() => onWrite?.(pathFor(target))} />}>{words}</HoverCardTrigger>
        <HoverCardContent side="bottom">
          <HoverCardTitle>No note yet</HoverCardTitle>
          <p className="text-text-secondary">Select it to write one.</p>
        </HoverCardContent>
      </HoverCard>
    );
  if (!only)
    return (
      <AdaptiveMenu
        title={`Which ${target}?`}
        trigger={
          <button type="button" data-link="ambiguous" className={AS_LINK} aria-label={`${words}, ${to.length} notes have this name`}>
            {words}
          </button>
        }
      >
        {to.map((ref) => (
          <AdaptiveMenuItem key={ref.itemId} icon="notebook" onSelect={() => navigate(notesPath(ref.projectId ?? "me", { item: ref.itemId, at }))}>
            {ref.path}
          </AdaptiveMenuItem>
        ))}
      </AdaptiveMenu>
    );

  const href = notesPath(only.projectId ?? "me", { item: only.itemId, at });
  const go = (event: MouseEvent) => {
    // A new tab or window is still the browser's to open.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href);
  };
  const there = host.notes.get(only.itemId);
  const preview = there ? notePreview(there.text, at?.startsWith("^") ? { block: at.slice(1) } : { heading: at }) || "This note is empty." : null;
  return (
    <>
      <HoverCard>
        {/* A held finger shows the preview here, not the phone's own link menu. */}
        <HoverCardTrigger render={<a href={href} data-link="note" className="[-webkit-touch-callout:none]" onClick={go} {...press} />}>{words}</HoverCardTrigger>
        <HoverCardContent side="bottom">
          <HoverCardTitle>{noteName(only.path)}</HoverCardTitle>
          {preview && <p className="text-text-secondary">{preview}</p>}
        </HoverCardContent>
      </HoverCard>
      {peek && (
        <AdaptiveDialog
          open
          onOpenChange={setPeek}
          title={noteName(only.path)}
          footer={
            <Button
              onClick={() => {
                setPeek(false);
                navigate(href);
              }}
            >
              Open
            </Button>
          }
        >
          <p className="type-body text-text-secondary">{preview ?? only.path}</p>
        </AdaptiveDialog>
      )}
    </>
  );
}

/** A note's text, with its `[[links]]` live. `links` is null until the brain has said where they go. */
export function NoteText({ note, notes, links, onWrite }: { note: BrainNote; notes: BrainNote[]; links: BrainLink[] | null; onWrite: ((path: string) => void) | null }) {
  const host = useMemo<Host>(
    () => ({ note, notes: new Map(notes.map((n) => [n.itemId, n])), goes: links && new Map(links.map((l) => [l.target, l.to])), onWrite }),
    [note, notes, links, onWrite],
  );
  return (
    <HostContext.Provider value={host}>
      <StreamingText text={note.text} remark={REMARK} elements={ELEMENTS} />
    </HostContext.Provider>
  );
}
