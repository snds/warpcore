import type { DiffLine } from "@unicron/ui";

/** Unchanged lines kept around each change, as `git diff` keeps them. */
const CONTEXT = 3;
/** Past this many lines a side, the whole of it is shown replaced: a fair answer, and never a slow one. */
const MAX_LINES = 3000;

/**
 * What changed between two versions of a doc's text, line by line (a line is a block: a paragraph, a
 * heading, a list item). Runs of unchanged lines between changes fold to a `hunk` heading, as a diff
 * draws them. The same text gives no lines.
 */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before ? before.split("\n") : [];
  const b = after ? after.split("\n") : [];
  const all = a.length > MAX_LINES || b.length > MAX_LINES ? replaced(a, b) : walk(a, b);
  return withHunks(all);
}

/** Every line, unchanged ones too, from the longest run the two have in common. */
function walk(a: string[], b: string[]): DiffLine[] {
  // Trim what both start and end with, so a small change in a long doc stays a small table.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  // common[i][j]: how many lines midA from i and midB from j share, in order.
  const common = Array.from({ length: midA.length + 1 }, () => new Uint32Array(midB.length + 1));
  for (let i = midA.length - 1; i >= 0; i -= 1)
    for (let j = midB.length - 1; j >= 0; j -= 1) common[i]![j] = midA[i] === midB[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);

  const lines: DiffLine[] = [];
  const same = (text: string, oldAt: number, newAt: number) => lines.push({ kind: "context", text, oldNumber: oldAt + 1, newNumber: newAt + 1 });
  for (let k = 0; k < start; k += 1) same(a[k]!, k, k);
  let i = 0;
  let j = 0;
  while (i < midA.length || j < midB.length) {
    if (i < midA.length && j < midB.length && midA[i] === midB[j]) {
      same(midA[i]!, start + i, start + j);
      i += 1;
      j += 1;
    } else if (j < midB.length && (i === midA.length || common[i]![j + 1]! >= common[i + 1]![j]!)) {
      lines.push({ kind: "added", text: midB[j]!, newNumber: start + j + 1 });
      j += 1;
    } else {
      lines.push({ kind: "removed", text: midA[i]!, oldNumber: start + i + 1 });
      i += 1;
    }
  }
  for (let k = 0; k < a.length - endA; k += 1) same(a[endA + k]!, endA + k, endB + k);
  // Removed before added inside each run of changes, as diffs read.
  return reorder(lines);
}

function replaced(a: string[], b: string[]): DiffLine[] {
  return [...a.map((text, at): DiffLine => ({ kind: "removed", text, oldNumber: at + 1 })), ...b.map((text, at): DiffLine => ({ kind: "added", text, newNumber: at + 1 }))];
}

function reorder(lines: DiffLine[]): DiffLine[] {
  const out: DiffLine[] = [];
  let run: DiffLine[] = [];
  const flush = () => {
    out.push(...run.filter((l) => l.kind === "removed"), ...run.filter((l) => l.kind === "added"));
    run = [];
  };
  for (const line of lines) {
    if (line.kind === "context") {
      flush();
      out.push(line);
    } else run.push(line);
  }
  flush();
  return out;
}

/** Only the changes and CONTEXT lines around each, with a `hunk` heading before each group. */
function withHunks(lines: DiffLine[]): DiffLine[] {
  const changed = lines.map((l) => l.kind !== "context");
  if (!changed.some(Boolean)) return [];
  const keep = lines.map((_, at) => {
    for (let k = Math.max(0, at - CONTEXT); k <= Math.min(lines.length - 1, at + CONTEXT); k += 1) if (changed[k]) return true;
    return false;
  });
  const out: DiffLine[] = [];
  let at = 0;
  while (at < lines.length) {
    if (!keep[at]) {
      at += 1;
      continue;
    }
    const group: DiffLine[] = [];
    while (at < lines.length && keep[at]) group.push(lines[at++]!);
    const first = group[0]!;
    const oldStart = group.find((l) => l.oldNumber !== undefined)?.oldNumber ?? first.newNumber ?? 1;
    const newStart = group.find((l) => l.newNumber !== undefined)?.newNumber ?? first.oldNumber ?? 1;
    const oldCount = group.filter((l) => l.kind !== "added").length;
    const newCount = group.filter((l) => l.kind !== "removed").length;
    out.push({ kind: "hunk", text: `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@` }, ...group);
  }
  return out;
}
