import { type BrainItemId, type BrainNote, BrainError, lineDiff } from "./brain";
import { linkPaths, noteLinks, noteName, stripCode, wikiLinks } from "./note-links";

/**
 * Renaming or moving a note with every link to it, by the same rules as Synapse (`crates/sy-check/src/rename.rs`):
 *
 * - **By name stays by name.** `[[plan]]` becomes `[[new-name]]`; a path stays a path, with or without its `.md`; a
 *   Markdown address stays relative to its file. Headings, blocks and shown words are never touched.
 * - **Only what has to change.** A link that still goes to the same note (an alias, a name that didn't change) is left.
 * - **Other notes keep their links too.** When another note already has the new name, links to that note become paths.
 *
 * Pure: the page shows it before anything is asked for, and a brain uses it to make the proposal.
 */
export type NoteRename = {
  from: string;
  to: string;
  /** The moved note first, then each note whose links change. */
  notes: { itemId: BrainItemId; path: string; before: string; after: string; diff: string }[];
  /** How many links are rewritten, in all of them. */
  links: number;
};

type Edit = { from: number; to: number; text: string };

/** `[words](address)` outside code, and where the address sits, without its `#heading`. */
function addresses(text: string): { target: string; from: number; to: number }[] {
  if (!text.includes("](")) return [];
  const found: { target: string; from: number; to: number }[] = [];
  for (const match of stripCode(text).matchAll(/\]\([ \t]*(?:<([^>\n]*)>|([^()\s<>]+))/g)) {
    const raw = match[1] ?? match[2]!;
    const target = raw.replace(/[#?].*$/, "");
    if (!target || /^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("//")) continue;
    const from = match.index + match[0].indexOf(raw, 2);
    found.push({ target, from, to: from + target.length });
  }
  return found;
}

const decoded = (address: string) => {
  try {
    return decodeURIComponent(address);
  } catch {
    return address;
  }
};

/** `path` as reached from `folder`. */
function relativeTo(folder: string, path: string): string {
  const dirs = folder.split("/").filter(Boolean);
  const parts = path.split("/");
  let shared = 0;
  while (shared < dirs.length && shared < parts.length - 1 && dirs[shared] === parts[shared]) shared++;
  return [...dirs.slice(shared).map(() => ".."), ...parts.slice(shared)].join("/");
}

/** A name a link can hold: none of the marks that end a link or start its heading. */
const linkable = (path: string) => path.endsWith(".md") && !/[[\]|#^\\\n]/.test(path) && path.split("/").every((p) => p !== "" && !p.startsWith(".") && p === p.trim() && p !== ".md");

/** Notes other tools find by their exact name, so the name isn't the person's to change. */
export const fixedName = (path: string) => /(^|\/)(SKILL|SESSION-STATE|AGENTS|CLAUDE|MEMORY)\.md$/.test(path);

/** Plans the move among a scope's notes. Refuses with `not_found`, `bad_path` or `taken`. */
export function renameNote(notes: BrainNote[], itemId: BrainItemId, to: string): NoteRename {
  const moved = notes.find((n) => n.itemId === itemId);
  if (!moved) throw new BrainError("not_found");
  const from = moved.path;
  if (to === from || fixedName(from) || fixedName(to) || !linkable(to) || to.length > 300) throw new BrainError("bad_path");
  // On a Mac or Windows two names that differ only in case are one file.
  if (notes.some((n) => n.path.toLowerCase() === to.toLowerCase())) throw new BrainError("taken");

  const pathNow = (note: BrainNote) => (note.itemId === itemId ? to : note.path);
  const was = noteLinks(notes);
  const now = noteLinks(notes.map((n) => (n.itemId === itemId ? { ...n, path: to } : n)));
  const byPath = new Map(notes.map((n) => [n.path, n]));
  const at = (path: string | null) => (path === null ? undefined : (byPath.get(path) ?? byPath.get(`${path}.md`)));

  const plan: NoteRename = { from, to, notes: [], links: 0 };
  for (const note of [moved, ...notes.filter((n) => n !== moved)]) {
    const edits: Edit[] = [];
    const source = pathNow(note);

    for (const link of wikiLinks(note.text)) {
      if (!link.target) continue;
      const before = was.resolve(link.target, note.path);
      // A link that already went nowhere, or to several notes, isn't this move's to settle.
      if (before.length !== 1) continue;
      const goes = (target: string) => {
        const hits = now.resolve(target, source);
        return hits.length === 1 && hits[0]!.itemId === before[0]!.itemId;
      };
      if (goes(link.target)) continue;
      const want = pathNow(before[0]!);
      const name = noteName(want);
      const byName = !link.target.includes("/") && !link.target.endsWith(".md");
      edits.push({ from: link.targetFrom, to: link.targetTo, text: byName && goes(name) ? name : link.target.endsWith(".md") ? want : want.replace(/\.md$/, "") });
    }

    for (const address of addresses(note.text)) {
      const bare = decoded(address.target);
      const root = bare.startsWith("/");
      const beside = root ? null : linkPaths.normalize(`${linkPaths.folder(note.path)}/${bare}`);
      const relative = !root && at(beside);
      const goesTo = relative || at(root ? bare.slice(1) : bare);
      let want: string;
      if (goesTo) want = pathNow(goesTo);
      // Anything else beside a note that moves, a picture say, is still where it was.
      else if (note === moved && beside && !root) want = beside;
      else continue;
      if (goesTo && goesTo !== moved && note !== moved) continue;
      if (goesTo && !bare.endsWith(".md")) want = want.replace(/\.md$/, "");
      let path = root ? `/${want}` : relative || !goesTo ? relativeTo(linkPaths.folder(source), want) : want;
      if (bare.startsWith("./") && !path.startsWith("../")) path = `./${path}`;
      if (path === bare) continue;
      // Written with a space it sits in `<…>` and stays plain; else what would end it is escaped.
      const text = address.target.includes(" ") ? path : path.replace(/[%\s()#?]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
      edits.push({ from: address.from, to: address.to, text });
    }

    if (edits.length === 0 && note !== moved) continue;
    let after = note.text;
    for (const edit of edits.sort((a, b) => b.from - a.from)) after = after.slice(0, edit.from) + edit.text + after.slice(edit.to);
    plan.links += edits.length;
    plan.notes.push({ itemId: note.itemId, path: note.path, before: note.text, after, diff: lineDiff(note.text, after) });
  }
  return plan;
}
