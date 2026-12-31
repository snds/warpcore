import { EXPERTS, type ExpertId, type ExpertReview, filesInDiff } from "@warpcore/contracts";
import type { ChatMessage, Gateway } from "../gateway";
import { DATA_RULE, quoteData } from "../prompt/quote";
import { polish, readFixes } from "./polish";

/**
 * Whoever makes something never reviews it (agent roles canvas, approved by Sean 2026-12-29). When a thread's changes
 * are ready, Warpcore looks at which files changed, and has an expert in each of those fields read them, then the
 * Checker. The maker can't choose who, or skip it. Only the person approves: a review is advice to them.
 */

/** Sent back to the maker at most this often. After that the person hears what's still open. */
export const MAX_SENT_BACK = 2;
/** Past this a model would skim, so the person is told it wasn't reviewed. */
const MOST_CHARS = 150_000;
const SMALL_LINES = 20;
const REVIEW_MS = 5 * 60_000;
const WORDS_CHARS = 4_000;

type Field = Extract<ExpertId, "design" | "front_end" | "back_end">;

const STYLES = /\.(css|scss|sass|less)$/i;
const WORDS = /\.(md|mdx|txt)$/i;
const DESIGN = /(^|\/)(tokens?|themes?|icons?|design)\/|\.tokens\.json$|\.svg$/i;
const FRONT = /\.([jt]sx|vue|svelte|astro|html?|css|scss|sass|less|swift|storyboard|xib)$|(^|\/)(web|ui|client|frontend|components|pages|screens|hooks)\//i;
const BACK = /\.(sql|py|go|rs|rb|java|kt|php|cs|ex|sh|tf|prisma|proto)$|(^|\/)(api|server|backend|db|database|migrations|drizzle|deploy|infra|\.github)\/|(^|\/)(Dockerfile|Makefile)$|\.ya?ml$/i;

/** Whose work a file is, by its name. Null: it doesn't say. */
export function fieldOf(path: string): Field | null {
  if (BACK.test(path) && !/\.([jt]sx|vue|svelte|css|scss|sass|less)$/i.test(path)) return "back_end";
  if (DESIGN.test(path)) return "design";
  if (FRONT.test(path)) return "front_end";
  return null;
}

/** Small means small: only looks or words, and few lines. Never how it works, data, or security. */
export function isSmall(diff: string): boolean {
  const files = filesInDiff(diff);
  const lines = diff.split("\n").filter((line) => /^[+-](?![+-]{2} )/.test(line)).length;
  return lines <= SMALL_LINES && files.every((it) => it.change === "modified" && (STYLES.test(it.path) || WORDS.test(it.path)));
}

/** Who reads the changes before the Checker, by what they touch. */
export function reviewersOf(diff: string, maker: ExpertId): Field[] {
  if (isSmall(diff)) return [];
  const own: Field | null = maker === "front_end" || maker === "back_end" ? maker : maker === "design" ? "front_end" : null;
  const fields = new Set<Field>();
  for (const { path } of filesInDiff(diff)) {
    if (WORDS.test(path)) continue;
    const field = fieldOf(path) ?? own;
    if (field) fields.add(field);
  }
  return EXPERTS.map((it) => it.id).filter((id): id is Field => fields.has(id as Field));
}

const LOOKS_FOR: Record<Field | "checker", string> = {
  design: "You're a senior Design expert. Look at how it works, looks, and reads: whether it fits the person's goal, uses the project's own components and tokens, covers every state, can be used by everyone, and says things plainly.",
  front_end: "You're a senior Front end expert. Look at what people see and press, in code: whether it's correct, uses the project's own components and tokens, handles loading, errors, and quick repeated presses, works by keyboard and screen reader, and is tested.",
  back_end: "You're a senior Back end expert. Look at servers, data, and signing in: whether it's correct, checks who may do what, trusts nothing from outside, keeps secrets out, changes stored data safely, holds up when run twice or stopped halfway, and is tested.",
  checker: "You're the Checker, the last to look before the person. Experts in the field have read it already. Look at the whole result fresh: does it do what was asked, all of it, and nothing else? Would the person be glad to get this?",
};

const RULE = [
  "Someone else made these changes, and you review them. You see what was asked, what the maker says, and the changes themselves. You can't run anything, so never say that something works or was tested.",
  "Judge the changes, not what the maker says of them. Send them back only for a real problem: something wrong, missing, unsafe, or not what was asked. Taste isn't a problem, and neither is something that was already so before.",
  "You see only the lines that changed. The code around them already works: sign-in, set-up, and helpers they call are there and right. A guess about what you can't see is no reason to send work back, and neither is a test that could be more thorough. If you can't point at a changed line and say what goes wrong because of it, it passes.",
  "Begin with one line that is only PASS or only FIX. After PASS, add at most one short sentence, or nothing. After FIX, list each problem in a line of its own: the file, what's wrong, and what would put it right. Nothing else.",
].join(" ");

/** To the Checker alone, and last: a small model leaves out what it was told earlier, and what it may leave out. */
const POLISH = [
  "Now review the changes. As the Checker you also fix small polish yourself, so after PASS always write a second line: either POLISH: none, or POLISH: and the mistake an added line has: a misspelled word, wrong grammar, or the wrong spacing or color. Read each added line letter by letter for this. A line with no mistake stays as it is, even if you'd say it differently. For each mistake, then write three lines like these:",
  "CHANGE path/of/the/file\n- the whole line as it is\n+ the whole line as it should be",
  "At most three. Fix only spacing, wording, or a color, never how it works, data, or security, and never a number or a link.",
].join("\n");

/** To the others, so a typo doesn't send work round again. */
const LEAVE_POLISH = "Now review the changes. A misspelled word, or spacing or a color that's slightly off, is no reason to send them back: the Checker, who reads them after you, fixes those.";

/** What a reviewer wrote. Null when it doesn't say either way: that's no review. */
export function readReview(text: string): { passes: boolean; words: string } | null {
  const lines = text.trim().split("\n");
  const verdict = /^\W*(pass|fix)\W*$/i.exec(lines[0]?.trim() ?? "")?.[1]?.toLowerCase();
  if (!verdict) return null;
  const words = lines.slice(1).join("\n").trim().slice(0, WORDS_CHARS);
  // Sent back without a reason, there'd be nothing to do about it.
  return verdict === "fix" && !words ? null : { passes: verdict === "pass", words };
}

export type Changes = { asked: string; summary: string; diff: string; maker: ExpertId; alias: string; /** Whether the Checker may fix small things in it. */ mayPolish?: boolean };

async function ask(gateway: Gateway, by: Field | "checker", { asked, summary, diff, alias, mayPolish }: Changes, signal: AbortSignal): Promise<ExpertReview> {
  try {
    const messages: ChatMessage[] = [
      { role: "system", content: `${LOOKS_FOR[by]}\n\n${RULE}\n\n${DATA_RULE}` },
      { role: "user", content: [quoteData("what was asked", asked.slice(-20_000)), quoteData("what the maker says", summary.slice(0, WORDS_CHARS)), quoteData("the changes", diff), mayPolish && (by === "checker" ? POLISH : LEAVE_POLISH)].filter(Boolean).join("\n\n") },
    ];
    const stream = await gateway.stream(alias, messages, signal);
    let text = "";
    for await (const chunk of stream.chunks) if ("text" in chunk) text += chunk.text;
    const read = readReview(text);
    if (!read) return { by, passes: null, words: "" };
    if (by !== "checker" || !read.passes) return { by, ...read };
    const { words, fixes } = readFixes(read.words);
    const { fixed } = polish(diff, mayPolish ? fixes : []);
    return { by, passes: true, words, ...(fixed.length && { fixed }) };
  } catch {
    // Not reviewed is said as it is, and never holds the work up.
    return { by, passes: null, words: "" };
  }
}

/** Each field's expert reads the changes, then the Checker, unless they already have to go back. */
export async function reviewChanges(gateway: Gateway, changes: Changes, stopped?: AbortSignal): Promise<ExpertReview[]> {
  const signal = AbortSignal.any([AbortSignal.timeout(REVIEW_MS), ...(stopped ? [stopped] : [])]);
  const fields = reviewersOf(changes.diff, changes.maker);
  if (changes.diff.length > MOST_CHARS) return [...fields, "checker" as const].map((by) => ({ by, passes: null, words: "" }));
  const said = await Promise.all(fields.map((by) => ask(gateway, by, changes, signal)));
  if (said.some((it) => it.passes === false)) return said;
  return [...said, await ask(gateway, "checker", changes, signal)];
}

const nameOf = (id: string) => EXPERTS.find((it) => it.id === id)?.name ?? id;

/** What goes back to the maker. Quoted: the reviewers are models, who read what a model wrote. */
export const sentBackText = (reviews: ExpertReview[]) =>
  `Other experts reviewed your changes and found problems. Check each one against the code: fix it if it's right, and if it isn't, leave it and say why. Keep to what was asked. The person hasn't seen this, so in your last message say what the whole change does.\n${quoteData("the review", reviews.filter((it) => it.passes === false).map((it) => `${nameOf(it.by)}:\n${it.words}`).join("\n\n"))}`;

/** How the review went, for the project's chat. */
export function reviewText(reviews: ExpertReview[]): string {
  const names = (passes: boolean | null) => reviews.filter((it) => it.passes === passes).map((it) => nameOf(it.by)).join(" and ");
  return [
    names(true) && `Reviewed and passed by ${names(true)}.`,
    ...reviews.flatMap((it) => (it.fixed ?? []).map(({ path, was, now }) => `${nameOf(it.by)} changed a line in ${path}, from "${was}" to "${now}".`)),
    ...reviews.filter((it) => it.passes === false).map((it) => `${nameOf(it.by)} still finds problems:\n${it.words}`),
    names(null) && `Not reviewed by ${names(null)}: the review didn't go through.`,
  ].filter(Boolean).join("\n");
}
