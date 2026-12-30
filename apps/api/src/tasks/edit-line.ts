import { splitDiff } from "@warpcore/contracts";
import { applyHunks, parsePatch, PatchError } from "./apply";
import { hunksOf } from "./latest-fix";

/** A line of someone's own in the changes an agent made, before they're sent. */

export const MOVED_ON = "That line has changed since. Look at it again, then try once more.";
export const NOTHING_LEFT = "That would undo the only change. Discard the changes instead.";

const NO_NEWLINE = "\n\\ No newline at end of file";
/** Lines as a diff has them: a last one with no line break says so, and differs from the same words with one. */
const diffLines = (text: string | null) => {
  if (!text) return [];
  const lines = text.replace(/\n$/, "").split("\n");
  if (!text.endsWith("\n")) lines[lines.length - 1] += NO_NEWLINE;
  return lines;
};

/** The files that aren't the same in two versions of the same changes. */
export function changedBetween(was: string, now: string): string[] {
  const [before, after] = [was, now].map((diff) => new Map(splitDiff(diff).map(({ file, text }) => [file.path, text]))) as [Map<string, string>, Map<string, string>];
  return [...new Set([...before.keys(), ...after.keys()])].filter((path) => before.get(path) !== after.get(path));
}

export type LineEdit = { path: string; line: number; code: string; text: string };
export type Edited = { diff: string; /** The file is as it was before any of this, so it's no longer among the changes. */ gone: boolean; before: string; after: string };

/** `read` gives a file as it was before the changes. Throws a `PatchError`, in words for the person, when the line isn't what they saw. */
export async function editLine(diff: string, edit: LineEdit, read: (path: string) => Promise<string | null>): Promise<Edited> {
  const blocks = diff.split(/^(?=diff --git )/m);
  const patches = blocks.map((block) => {
    try {
      return block.startsWith("diff --git ") ? parsePatch(block)[0]! : null;
    } catch {
      // A picture or a link: not this file, or not one with lines.
      return null;
    }
  });
  const at = patches.findIndex((it) => it?.path === edit.path && it.change !== "deleted");
  const patch = patches[at];
  if (!patch) throw new PatchError(MOVED_ON);
  const base = patch.change === "added" ? null : await read(patch.fromPath);
  if (base === null && patch.change !== "added") throw new PatchError("Warpcore couldn't read that file. Try again.");
  const before = applyHunks(base, patch) ?? "";
  const lines = before.split("\n");
  // The app shows a Windows line without the end it keeps here.
  const end = lines[edit.line - 1]?.endsWith("\r") ? "\r" : "";
  const bare = (text: string) => text.replace(/\r$/, "");
  if (lines[edit.line - 1] === undefined || bare(lines[edit.line - 1]!) !== bare(edit.code)) throw new PatchError(MOVED_ON);
  lines.splice(edit.line - 1, 1, ...edit.text.replace(/\r\n?/g, "\n").split("\n").map((it) => it + end));
  const after = lines.join("\n");
  const hunks = hunksOf(diffLines(base), diffLines(after));
  if (!hunks) throw new PatchError("This file has too many changes to edit here.");
  const head = blocks[at]!.split(/^@@ /m)[0]!;
  // With nothing left of its lines, a file still counts when it's new, or was moved or given another mode.
  const gone = hunks.length === 0 && patch.change === "modified" && !/^new mode /m.test(head);
  // A moved file with no lines changed until now has no `---` and `+++` yet. It's never here: only shown lines are edited.
  blocks[at] = gone ? "" : hunks.length ? head + hunks.join("\n") + "\n" : head.replace(/^(?:---|\+\+\+) .*\n/gm, "");
  const next = blocks.join("");
  if (!next.includes("diff --git ")) throw new PatchError(NOTHING_LEFT);
  return { diff: next, gone, before, after };
}
