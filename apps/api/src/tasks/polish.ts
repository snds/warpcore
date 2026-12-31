import type { ExpertReview } from "@warpcore/contracts";
import { parsePatch, type FilePatch } from "./apply";

/**
 * The Checker fixes small polish itself (agent roles canvas, approved by Sean 2026-12-29): spacing, wording, a color.
 * Never how it works, data, or security. A model writes the fixes, so code says which are small. Anything else is
 * left out, and the changes stay as they were.
 */

export type Fix = NonNullable<ExpertReview["fixed"]>[number];

/** More than this isn't polish. */
const MOST_FIXES = 3;
const MOST_CHARS = 300;

const DOCS = /\.mdx?$/i;
/** Words an agent works by, not words for a reader. */
const FOR_AGENTS = /(^|\/)(AGENTS|CLAUDE|GEMINI|SKILL)[^/]*\.md$|(^|\/)\.[^/]+\//i;
const STYLES = /\.(css|scss|sass|less)$/i;
const MARKUP = /\.([jt]sx|vue|svelte|astro|html?)$/i;

/** One property that only changes how something looks, and its value. */
const LOOKS = /^((?:background-|border-(?:[a-z]+-)*|outline-|text-decoration-)?color|(?:margin|padding)(?:-[a-z]+)*|(?:row-|column-)?gap|border(?:-[a-z]+)*-radius|font-(?:size|weight)|line-height|letter-spacing)\s*:\s*([\w#.,%() -]+);$/;
/** Words between two tags, with nothing else on the line that a change could touch. */
const BETWEEN = /^((?:<[^<>{}]+>)?)([^<>{}=;`$\\]*\p{L}[^<>{}=;`$\\]*)(<\/[\w.-]+>)$/u;

const same = (a: readonly string[] | null, b: readonly string[] | null) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

/** Wording only: every number, link, and piece of code in it stays. */
const sameFacts = (was: string, now: string) => [/\d+/g, /https?:\/\/\S+|\]\([^)]*\)/g, /`[^`]*`/g].every((facts) => same(was.match(facts), now.match(facts)));

/** Small means small. */
export function isPolish({ path, was, now }: Fix): boolean {
  if (was === now || !was || !now || now.length > MOST_CHARS || /[\r\n]/.test(was + now)) return false;
  if (STYLES.test(path)) {
    const [before, after] = [LOOKS.exec(was), LOOKS.exec(now)];
    return before !== null && after !== null && before[1] === after[1] && !/url|expression/i.test(after[2]!);
  }
  if (MARKUP.test(path)) {
    const [before, after] = [BETWEEN.exec(was), BETWEEN.exec(now)];
    // A script or a style is code, whatever is in it.
    return before !== null && after !== null && before[1] === after[1] && before[3] === after[3] && !/^<\/(script|style)/i.test(after[3]!) && sameFacts(before[2]!, after[2]!);
  }
  if (DOCS.test(path) && !FOR_AGENTS.test(path)) return !/^(```|~~~|---|import |export |[<{|])/.test(was) && !/^(```|~~~|---|import |export |[<{|])/.test(now) && !/[<>{}]/.test(now) && sameFacts(was, now);
  return false;
}

/** The fixes in what the Checker wrote, and its other words. */
export function readFixes(text: string): { words: string; fixes: Fix[] } {
  const words: string[] = [];
  const fixes: Fix[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const path = /^\s*CHANGE:?\s+`?([^`]+?)`?\s*$/.exec(lines[i]!)?.[1];
    const [was, now] = [/^\s*-(.*)$/.exec(lines[i + 1] ?? "")?.[1], /^\s*\+(.*)$/.exec(lines[i + 2] ?? "")?.[1]];
    if (path && was !== undefined && now !== undefined) {
      fixes.push({ path, was: was.trim(), now: now.trim() });
      i += 2;
    } else if (!path && !/^\s*POLISH:/i.test(lines[i]!)) words.push(lines[i]!);
  }
  return { words: words.join("\n").trim(), fixes };
}

/** Where a line the maker added is, in the file as it is now. Null unless there's exactly one like it. */
function lineOf(file: FilePatch, was: string): number | null {
  const found: number[] = [];
  let moved = 0;
  for (const hunk of file.hunks) {
    // A hunk that only adds counts from the line before it.
    let line = hunk.oldStart + (hunk.oldCount === 0 ? 1 : 0) + moved;
    for (const it of hunk.lines) {
      if (it.kind === "+" && it.text.trim() === was) found.push(line);
      if (it.kind !== "-") line++;
      moved += it.kind === "+" ? 1 : it.kind === "-" ? -1 : 0;
    }
  }
  return found.length === 1 ? found[0]! : null;
}

const swapped = (line: string, was: string, now: string) => line.replace(was, () => now);

/** The changes with the Checker's small fixes in them. Only lines the maker wrote can change, one for one. */
export function polish(diff: string, fixes: readonly Fix[]): { diff: string; fixed: Fix[] } {
  const blocks = diff.split(/^(?=diff --git )/m);
  const fixed: Fix[] = [];
  for (const fix of fixes) {
    if (fixed.length === MOST_FIXES) break;
    if (!isPolish(fix)) continue;
    const at = blocks.findIndex((block) => fileIn(block)?.path === fix.path);
    const file = at < 0 ? null : fileIn(blocks[at]!);
    if (!file || lineOf(file, fix.was) === null) continue;
    const [head, ...hunks] = blocks[at]!.split(/^(?=@@ )/m);
    blocks[at] = [head, ...hunks.map((hunk) => hunk.split("\n").map((line) => (line.startsWith("+") && line.slice(1).trim() === fix.was ? swapped(line, fix.was, fix.now) : line)).join("\n"))].join("");
    fixed.push(fix);
  }
  return { diff: blocks.join(""), fixed };
}

function fileIn(block: string): FilePatch | null {
  try {
    return block.startsWith("diff --git ") ? parsePatch(block)[0]! : null;
  } catch {
    // A picture, or a link.
    return null;
  }
}

/** The same fixes in a copy of the files, by path. Null when a file isn't as the changes say. */
export function inFiles(diff: string, fixed: readonly Fix[]): { path: string; edit: (text: string) => string | null }[] {
  return [...new Set(fixed.map((it) => it.path))].map((path) => {
    const file = diff.split(/^(?=diff --git )/m).map(fileIn).find((it) => it?.path === path);
    return {
      path,
      edit(text) {
        const lines = text.split("\n");
        for (const { was, now } of fixed.filter((it) => it.path === path)) {
          const at = file ? lineOf(file, was) : null;
          if (at === null || lines[at - 1]?.trim() !== was) return null;
          lines[at - 1] = swapped(lines[at - 1]!, was, now);
        }
        return lines.join("\n");
      },
    };
  });
}

/** Docs have nothing to test. */
export const needsTests = (fixed: readonly Fix[]) => fixed.some((it) => !DOCS.test(it.path));

/** Two diffs of the same work: a name git gives a file's contents isn't part of it. */
export const sameWork = (a: string, b: string) => {
  const bare = (diff: string) => diff.replace(/^index .*\n/gm, "").trimEnd();
  return bare(a) === bare(b);
};

/** The maker runs the tests: it has the copy, and knows how. */
export const TEST_AGAIN =
  "The Checker passed your changes, and put a few small fixes of looks or words in your copy itself. Run the project's tests that cover them once more. Change nothing if they pass. If one fails because of such a fix, put that line back as it was. The person hasn't seen this, so in your last message say what the whole change does.";
