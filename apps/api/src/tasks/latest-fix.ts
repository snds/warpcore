import { applyHunks, parsePatch, type FilePatch } from "./apply";

/**
 * What changed between two sets of changes to the same files, as a diff: after a person asks for something different,
 * only what's new since they last looked.
 */

const AROUND = 3;
/** Past this many differing lines, telling which moved where isn't worth the wait. */
const MOST_EDITS = 2_000;

type Edit = { kind: " " | "-" | "+"; text: string };

/** Myers' shortest edit between two lists of lines, or null when they differ too much. */
export function lineEdits(a: readonly string[], b: readonly string[]): Edit[] | null {
  let from = 0;
  while (from < a.length && from < b.length && a[from] === b[from]) from++;
  let [endA, endB] = [a.length, b.length];
  while (endA > from && endB > from && a[endA - 1] === b[endB - 1]) (endA--, endB--);
  const [x0, y0] = [a.slice(from, endA), b.slice(from, endB)];
  const [n, m] = [x0.length, y0.length];
  const trail: Map<number, number>[] = [];
  let furthest = new Map<number, number>([[1, 0]]);
  let steps = -1;
  search: for (let d = 0; d <= Math.min(n + m, MOST_EDITS); d++) {
    trail.push(furthest);
    const next = new Map<number, number>();
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && (furthest.get(k - 1) ?? -1) < (furthest.get(k + 1) ?? -1));
      let x = down ? (furthest.get(k + 1) ?? 0) : (furthest.get(k - 1) ?? 0) + 1;
      let y = x - k;
      while (x < n && y < m && x0[x] === y0[y]) (x++, y++);
      next.set(k, x);
      if (x >= n && y >= m) {
        steps = d;
        break search;
      }
    }
    furthest = next;
  }
  if (steps < 0) return null;
  const middle: Edit[] = [];
  let [x, y] = [n, m];
  for (let d = steps; d >= 0; d--) {
    const seen = trail[d]!;
    const k = x - y;
    const down = k === -d || (k !== d && (seen.get(k - 1) ?? -1) < (seen.get(k + 1) ?? -1));
    const wasK = down ? k + 1 : k - 1;
    const wasX = seen.get(wasK) ?? 0;
    const wasY = wasX - wasK;
    while (x > wasX && y > wasY && x > 0 && y > 0) (middle.unshift({ kind: " ", text: x0[x - 1]! }), x--, y--);
    if (d === 0) break;
    if (down) (middle.unshift({ kind: "+", text: y0[y - 1]! }), y--);
    else (middle.unshift({ kind: "-", text: x0[x - 1]! }), x--);
  }
  const same = (lines: readonly string[]): Edit[] => lines.map((text) => ({ kind: " ", text }));
  return [...same(a.slice(0, from)), ...middle, ...same(a.slice(endA))];
}

const linesOf = (text: string | null) => (text === null || text === "" ? [] : text.replace(/\n$/, "").split("\n"));

/** One file's part of a unified diff, or null when nothing changed. */
function fileDiff(path: string, before: string | null, after: string | null): string | null {
  if (before === after) return null;
  const out = hunksOf(linesOf(before), linesOf(after));
  if (!out) return null;
  const head = [`diff --git a/${path} b/${path}`, ...(before === null ? ["new file mode 100644"] : after === null ? ["deleted file mode 100644"] : []), `--- ${before === null ? "/dev/null" : `a/${path}`}`, `+++ ${after === null ? "/dev/null" : `b/${path}`}`];
  return [...head, ...out].join("\n") + "\n";
}

/** The parts of a unified diff, line by line, or null when they differ too much. */
export function hunksOf(before: readonly string[], after: readonly string[]): string[] | null {
  const edits = lineEdits(before, after);
  if (!edits) return null;
  const out: string[] = [];
  let [oldAt, newAt] = [1, 1];
  for (let at = 0; at < edits.length; ) {
    if (edits[at]!.kind === " ") {
      (at++, oldAt++, newAt++);
      continue;
    }
    const start = Math.max(0, at - AROUND);
    // Runs of changes with little between them share one part.
    let end = at;
    for (let look = at; look < edits.length && look <= end + AROUND * 2; look++) if (edits[look]!.kind !== " ") end = look + 1;
    const part = edits.slice(start, Math.min(edits.length, end + AROUND));
    const count = (skip: "-" | "+") => part.filter((it) => it.kind !== skip).length;
    const back = at - start;
    const begins = (line: number, many: number) => (many === 0 ? line - back - 1 : line - back);
    out.push(`@@ -${begins(oldAt, count("+"))},${count("+")} +${begins(newAt, count("-"))},${count("-")} @@`, ...part.map((it) => it.kind + it.text));
    for (const it of edits.slice(at, start + part.length)) {
      if (it.kind !== "+") oldAt++;
      if (it.kind !== "-") newAt++;
    }
    at = start + part.length;
  }
  return out;
}

/**
 * `read` gives a file as it was before either set of changes. Null when a file they share can't be read, or no longer
 * fits: part of an answer would look like all of it.
 */
export async function latestFix(earlier: string, now: string, read: (path: string) => Promise<string | null>): Promise<string | null> {
  try {
    const [was, is] = [parsePatch(earlier), parsePatch(now)];
    const byPath = (files: FilePatch[]) => new Map(files.map((it) => [it.path, it] as const));
    const [before, after] = [byPath(was), byPath(is)];
    const parts: string[] = [];
    for (const path of new Set([...after.keys(), ...before.keys()])) {
      const [old, fresh] = [before.get(path), after.get(path)];
      if (JSON.stringify(old) === JSON.stringify(fresh)) continue;
      const states: (string | null)[] = [];
      for (const it of [old, fresh]) {
        const from = it?.fromPath ?? path;
        const needs = it ? it.change !== "added" : (old ?? fresh)!.change !== "added";
        const text = needs ? await read(from) : null;
        if (needs && text === null) return null;
        states.push(it ? applyHunks(text, it) : text);
      }
      const part = fileDiff(path, states[0]!, states[1]!);
      if (part) parts.push(part);
    }
    return parts.length ? parts.join("") : null;
  } catch {
    return null;
  }
}
