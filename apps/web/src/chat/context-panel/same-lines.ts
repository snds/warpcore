import type { DiffLine } from "@unicron/ui";
import type { LineNote } from "@warpcore/contracts";

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** A file's own lines. A last line break ends a line; it doesn't start one. */
export const linesOf = (text: string) => (text === "" ? [] : text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n"));

/**
 * A diff's lines with what stayed the same put back, from the file as it was before. `which` is every such run, or the
 * ones that start at these line numbers (after the change). A run left out keeps its `@@` heading, so it's counted.
 */
export function withSame(lines: readonly DiffLine[], before: string, which: "all" | ReadonlySet<number>): DiffLine[] {
  const base = linesOf(before);
  const out: DiffLine[] = [];
  let [oldAt, newAt] = [1, 1];
  const fill = (to: number) => {
    for (; oldAt < to; oldAt++, newAt++) out.push({ kind: "context", text: base[oldAt - 1] ?? "", oldNumber: oldAt, newNumber: newAt });
  };
  for (const line of lines) {
    if (line.kind === "hunk") {
      const at = HUNK.exec(line.text);
      // A part with no lines on one side is numbered by the line before it.
      const starts = at ? Number(at[1]) + (at[2] === "0" ? 1 : 0) : oldAt;
      const begins = at ? Number(at[3]) + (at[4] === "0" ? 1 : 0) : newAt;
      if (which === "all" || which.has(newAt)) fill(starts);
      else out.push(line);
      [oldAt, newAt] = [starts, begins];
      continue;
    }
    out.push(line);
    if (line.kind !== "added") oldAt++;
    if (line.kind !== "removed") newAt++;
  }
  if (which === "all") fill(base.length + 1);
  return out;
}

/** A file with nothing changed, as lines to show. */
export const plainLines = (text: string): DiffLine[] => linesOf(text).map((line, at) => ({ kind: "context", text: line, oldNumber: at + 1, newNumber: at + 1 }));

/** Where what was said about a line belongs now: its own number if it still reads the same, else the line that does, else the number. */
export function lineFor(lines: readonly DiffLine[], note: Pick<LineNote, "line" | "side" | "code">): DiffLine | null {
  const numbered = lines.find((it) => it.kind !== "hunk" && (note.side === "old" ? it.kind === "removed" && it.oldNumber === note.line : it.kind !== "removed" && it.newNumber === note.line)) ?? null;
  if (numbered?.text === note.code) return numbered;
  const moved = note.code.trim() ? lines.filter((it) => it.kind !== "hunk" && (it.kind === "removed") === (note.side === "old") && it.text === note.code) : [];
  return moved.length === 1 ? moved[0]! : numbered;
}
