import type { BrainLink, BrainBacklink, BrainNote, BrainSuggestion } from "./brain";

/**
 * Links between notes, `[[name]]`, read and resolved by the same rules as Synapse and the workspace's own checks
 * (Synapse `crates/sy-index/src/links.rs`; snds/workspace `09-tools/vault_links.py`), so one note's links go to the
 * same places in all three:
 *
 * - **Read:** `[[target#heading|alias]]`, `[[target#^block]]`, `![[embed]]`, and `\|` inside a table. A link inside
 *   code isn't a link.
 * - **Resolve:** a path (with or without `.md`), then a name: a file's base name, a SKILL.md's folder name, or a
 *   frontmatter alias. Live notes win over archives and templates, and a note beside the linking one breaks a tie.
 *   Two or more left is ambiguous, none is broken; neither is ever guessed.
 *
 * Pure text in, data out, so any brain that lists its notes can answer `links`, `backlinks` and `suggest`.
 */

export type WikiLink = {
  /** Empty for `[[#heading]]`, a link inside its own note. */
  target: string;
  heading: string | null;
  /** A `^block` mark's id. */
  block: string | null;
  alias: string | null;
  embed: boolean;
  /** 1-based. */
  line: number;
  /** Where the whole link sits in the text, and where its target does (so a rename touches nothing else). */
  from: number;
  to: number;
  targetFrom: number;
  targetTo: number;
};

const blank = (code: string) => code.replace(/[^\n]/g, " ");
/** Fenced and inline code as spaces, so places and lines still hold. */
export const stripCode = (text: string) => text.replace(/```[\s\S]*?```/g, blank).replace(/`[^`\n]*`/g, blank);

/** Every link outside code, in order. */
export function wikiLinks(text: string): WikiLink[] {
  if (!text.includes("[[")) return [];
  const scan = stripCode(text);
  const links: WikiLink[] = [];
  let line = 1;
  let counted = 0;
  for (const match of scan.matchAll(/(!?)\[\[([^\]\n]+?)\]\]/g)) {
    const from = match.index;
    for (; counted < from; counted++) if (scan[counted] === "\n") line++;
    const raw = match[2]!;
    const bar = raw.indexOf("|");
    const body = bar === -1 ? raw : raw.slice(0, bar).replace(/\\$/, "");
    const alias = bar === -1 ? "" : raw.slice(bar + 1).replaceAll("\\|", "|").trim();
    const hash = body.indexOf("#");
    const before = hash === -1 ? body : body.slice(0, hash);
    const anchor = hash === -1 ? "" : body.slice(hash + 1).trim();
    const target = before.trim().replace(/\\+$/, "");
    if (target.startsWith("<")) continue; // a template's placeholder
    const targetFrom = from + match[1]!.length + 2 + (before.length - before.trimStart().length);
    const block = anchor.startsWith("^") ? anchor.slice(1) : "";
    // `[[note#A#B]]` points at sub-heading B.
    const heading = anchor.startsWith("^") ? "" : anchor.slice(anchor.lastIndexOf("#") + 1);
    links.push({ target, heading: heading || null, block: block || null, alias: alias || null, embed: match[1] === "!", line, from, to: from + match[0].length, targetFrom, targetTo: targetFrom + target.length });
  }
  return links;
}

/** The frontmatter's `aliases`, as a list on one line or one item a line. */
export function aliasesIn(text: string): string[] {
  const front = text.replaceAll("\r\n", "\n").match(/^---[ \t]*\n([\s\S]*?\n)---[ \t]*(?:\n|$)/)?.[1];
  if (!front) return [];
  const clean = (a: string) => a.trim().replace(/^["']+|["']+$/g, "");
  const flow = front.match(/^aliases:[ \t]*\[(.*?)\]/m);
  if (flow) return flow[1]!.split(",").filter((a) => a.trim()).map(clean);
  const items = front.match(/^aliases:[ \t]*\n((?:[ \t]+-[ \t]+.+\n?)+)/m)?.[1] ?? "";
  return [...items.matchAll(/-[ \t]+(.+)/g)].filter((m) => m[1]!.trim()).map((m) => clean(m[1]!));
}

const folder = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
/** A path with its `.` and `..` steps taken, or null when it leaves the top. */
function normalize(path: string): string | null {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part !== "..") out.push(part);
    else if (out.pop() === undefined) return null;
  }
  return out.join("/");
}
export const linkPaths = { folder, normalize };
const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The name a note answers to on its own: its file without `.md`, or a SKILL.md's folder. */
export function noteName(path: string): string {
  const name = fileName(path);
  return name === "SKILL.md" ? fileName(folder(path)) : name.replace(/(?<=.)\.[^.]+$/, "");
}

/** Archives, logs and templates: a link lands there only when nothing live has the name. */
const setAside = (path: string) =>
  /(^|\/)_archive\//.test(path) || path.endsWith("session-log.md") || path.includes("templates/") || path.includes("node_modules/") || /^_template|-template\.md$/.test(fileName(path));
const live = (path: string) => path.endsWith(".md") && !setAside(path) && !folder(path).split("/").some((s) => s.startsWith("."));

/** The line a link sits on, as a person reads it: no list or heading marks, links as their words, cut to a length. */
function excerpt(line: string): string {
  const words = line
    .replace(/^\s*(?:[-*+>]\s+|#{1,6}\s+|\d+\.\s+|\[[ x]\]\s+)*/i, "")
    .replace(/!?\[\[([^\]\n]+?)\]\]/g, (_, inner: string) => {
      const [body, alias] = inner.replaceAll("\\|", "|").split("|");
      return alias?.trim() || body!.trim();
    })
    .trim();
  return words.length > 200 ? `${words.slice(0, 199).trimEnd()}…` : words;
}

/** How two headings compare: case, spacing and link brackets don't count. */
export const headingKey = (heading: string) => heading.replaceAll("[[", "").replaceAll("]]", "").trim().split(/\s+/).join(" ").toLowerCase();

const withoutFront = (text: string) => text.replaceAll("\r\n", "\n").replace(/^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/, "");

/**
 * The first words a link leads to, for its preview: the note's opening, or the heading's section, or the marked
 * block. An anchor that isn't there any more falls back to the opening. Empty for an empty note.
 */
export function notePreview(text: string, at: { heading?: string | null; block?: string | null } = {}): string {
  const lines = withoutFront(text).split("\n");
  const code = stripCode(lines.join("\n")).split("\n");
  const isHeading = (line: string) => /^#{1,6}[ \t]/.test(line);
  let from = 0;
  if (at.block) {
    const marked = code.findIndex((l) => new RegExp(`(?:^|\\s)\\^${at.block!.replace(/[^A-Za-z0-9-]/g, "")}[ \\t]*$`).test(l));
    if (marked !== -1) return excerpt(lines[marked]!.replace(/\s*\^[A-Za-z0-9-]+[ \t]*$/, "") || (lines[marked - 1] ?? ""));
  } else if (at.heading) {
    const want = headingKey(at.heading);
    from = code.findIndex((l) => isHeading(l) && headingKey(l.replace(/^#{1,6}[ \t]+/, "").replace(/[ \t#]*$/, "")) === want) + 1;
  }
  const words: string[] = [];
  for (let i = from; i < lines.length; i++) {
    if (isHeading(code[i]!)) {
      if (words.length) break; // a preview is one section's opening, not two run together
      continue;
    }
    if (!lines[i]!.trim() || /^(```|---$|\|[-: |]+\|$)/.test(lines[i]!.trim())) continue;
    words.push(excerpt(lines[i]!));
    if (words.join(" ").length > 200) break;
  }
  return excerpt(words.join(" "));
}

/** A set of notes (one project's, or the person's own) and the links between them. */
export function noteLinks(notes: BrainNote[]) {
  const byPath = new Map(notes.map((n) => [n.path, n]));
  const byName = new Map<string, BrainNote[]>();
  const aliases = new Map(notes.map((n) => [n.path, aliasesIn(n.text)]));
  for (const note of notes)
    for (const name of new Set([noteName(note.path), ...aliases.get(note.path)!])) byName.set(name, [...(byName.get(name) ?? []), note]);

  /** The notes with a name: the live ones, or the set-aside ones when nothing live has it. */
  function named(name: string): BrainNote[] {
    const all = byName.get(name) ?? [];
    const alive = all.filter((n) => live(n.path));
    return alive.length ? alive : all;
  }

  /** The notes a link fits: one is where it goes, several is ambiguous, none is broken. */
  function resolve(target: string, source: string): BrainNote[] {
    const at = byPath.get(target) ?? byPath.get(`${target}.md`);
    if (at) return [at];
    const hits = named(target);
    const beside = hits.filter((n) => folder(n.path) === folder(source));
    return hits.length > 1 && beside.length === 1 ? beside : hits;
  }

  const ref = (n: BrainNote) => ({ itemId: n.itemId, projectId: n.projectId, path: n.path });

  return {
    resolve,

    /** Each link in a note, in order, and where it goes. */
    links(note: BrainNote): BrainLink[] {
      return wikiLinks(note.text)
        .filter((l) => l.target)
        .map((l) => ({ target: l.target, heading: l.heading, block: l.block, alias: l.alias, embed: l.embed, line: l.line, to: resolve(l.target, note.path).map(ref) }));
    },

    /** The notes that link to this one, each with the first line that does. */
    backlinks(note: BrainNote): BrainBacklink[] {
      const found: BrainBacklink[] = [];
      for (const from of notes) {
        if (from.itemId === note.itemId) continue;
        const link = wikiLinks(from.text).find((l) => {
          const hits = l.target ? resolve(l.target, from.path) : [];
          return hits.length === 1 && hits[0]!.itemId === note.itemId;
        });
        if (link) found.push({ ...ref(from), line: link.line, text: excerpt(from.text.split("\n")[link.line - 1] ?? "") });
      }
      return found;
    },

    /** Notes whose name, alias or path fits what's typed after `[[`, best first. */
    suggest(prefix: string, limit = 8): BrainSuggestion[] {
      const typed = prefix.trim().toLowerCase();
      // 0: the name starts with it; 1: a word in it does; 2: it's somewhere in the name; 3: only in the path.
      const rank = (name: string) => {
        const lower = name.toLowerCase();
        if (lower.startsWith(typed)) return 0;
        const at = lower.indexOf(typed);
        if (at === -1) return null;
        return /[\s/_.-]/.test(lower[at - 1]!) ? 1 : 2;
      };
      const found: { rank: number; suggestion: BrainSuggestion }[] = [];
      for (const note of notes) {
        const name = noteName(note.path);
        const own = rank(name);
        const alias = aliases.get(note.path)!.map((a) => ({ a, rank: rank(a) })).filter((x) => x.rank !== null).sort((x, y) => x.rank! - y.rank!)[0];
        const byAlias = alias && (own === null || alias.rank! < own);
        const best = byAlias ? alias.rank! : (own ?? (note.path.toLowerCase().includes(typed) ? 3 : null));
        if (best === null) continue;
        // The name alone when it can only mean this note; else its path.
        const hits = named(name);
        const target = hits.length === 1 && hits[0]!.itemId === note.itemId ? name : note.path.replace(/\.md$/, "");
        found.push({ rank: best + (live(note.path) ? 0 : 4), suggestion: { ...ref(note), name, alias: byAlias ? alias.a : null, link: byAlias ? `${target}|${alias.a}` : target } });
      }
      return found
        .sort((a, b) => a.rank - b.rank || a.suggestion.name.length - b.suggestion.name.length || a.suggestion.path.localeCompare(b.suggestion.path))
        .slice(0, limit)
        .map((f) => f.suggestion);
    },
  };
}
