/**
 * Lessons about chat names, by rule and not by a model: what the person changed in a name Warpcore wrote says it plainly,
 * and the same rule then holds for every name, whichever model writes it.
 */
export type NameChange = { swap: { from: string; to: string } | null };

const wordsOf = (title: string) => title.trim().split(/\s+/).filter(Boolean);
const bare = (word: string) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
const same = (a: string, b: string) => bare(a).toLowerCase() === bare(b).toLowerCase();
/** Where `phrase` begins in `title`, or -1. */
const at = (title: string[], phrase: string[]) => (phrase.length ? title.findIndex((_, i) => phrase.every((w, k) => title[i + k] !== undefined && same(title[i + k]!, w))) : -1);

/** The most words one lesson swaps. More than that is another name, not a correction. */
const MOST_WORDS = 2;

/** What a rename teaches, if anything. `written` is the name Warpcore gave. */
export function changeIn(written: string, renamed: string, project: string | null): NameChange | null {
  const [a, b] = [wordsOf(written), wordsOf(renamed)];
  const named = wordsOf(project ?? "");
  if (at(a, named) >= 0 && b.length > 0 && at(b, named) < 0) return { swap: null };
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const [from, to] = [a.slice(start, a.length - end), b.slice(start, b.length - end)].map((it) => it.map(bare).filter(Boolean)) as [string[], string[]];
  // Something has to stay, or the whole name was replaced and there's nothing to learn from it.
  if (start + end === 0 || !from.length || !to.length || from.length > MOST_WORDS || to.length > MOST_WORDS) return null;
  // Only the first letter's case: that comes from where the word stands, not from how it's written.
  if (start === 0 && from.join(" ").toLowerCase() === to.join(" ").toLowerCase() && from.join(" ").slice(1) === to.join(" ").slice(1)) return null;
  return { swap: { from: from.join(" "), to: to.join(" ") } };
}

/** Words left hanging at an end once a name is taken out of the middle: "Settings for". */
const HANGING = /^(?:the|a|an|for|in|of|on|to|with|and|[-–—:·|/]+)$/i;

/** A name with one lesson applied. The same name when it has nothing to change. */
export function applied(title: string, change: NameChange, project: string | null): string {
  const words = wordsOf(title);
  const find = change.swap ? wordsOf(change.swap.from) : wordsOf(project ?? "");
  const i = at(words, find);
  if (i < 0) return title;
  let out = [...words.slice(0, i), ...(change.swap ? [change.swap.to] : []), ...words.slice(i + find.length)];
  if (!change.swap) {
    while (out.length && HANGING.test(out[0]!)) out = out.slice(1);
    while (out.length && HANGING.test(out.at(-1)!)) out = out.slice(0, -1);
  }
  // A chat named only after its project keeps that: no name at all says less.
  if (!out.length) return title;
  const name = out.join(" ");
  return i === 0 ? name[0]!.toUpperCase() + name.slice(1) : name;
}
