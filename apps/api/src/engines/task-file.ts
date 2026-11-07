/**
 * A checkpoint's task file. Besides what's asked, it carries the work so far as a diff, because a
 * resumed task may get a new sandbox, or another engine. The diff comes first and its end marker can't
 * occur inside it, since every line of a patch starts with a prefix, so the person's words can't move it.
 */
const START = /^<!-- warpcore:work-so-far base=([0-9a-f]{7,64}) -->\n/;
const END = "\n<!-- warpcore:end-work-so-far -->\n";

/** Leaves room in the checkpoint's 1 MB for the task itself. */
const MAX_DIFF_CHARS = 800_000;

export type TaskFile = { text: string; work: { base: string; diff: string } | null };

export function composeTaskFile(file: TaskFile): string {
  if (!file.work?.diff) return file.text;
  if (file.work.diff.length > MAX_DIFF_CHARS) {
    return `${file.text}\n\nNote: this task's earlier changes were too large to keep, so they're gone. Start them again.\n`;
  }
  return `<!-- warpcore:work-so-far base=${file.work.base} -->\n${file.work.diff}${END}${file.text}`;
}

export function parseTaskFile(raw: string): TaskFile {
  const start = START.exec(raw);
  if (!start?.[1]) return { text: raw, work: null };
  const at = raw.indexOf(END);
  if (at < 0) return { text: raw, work: null };
  return { text: raw.slice(at + END.length), work: { base: start[1], diff: raw.slice(start[0].length, at) } };
}
