import { EXPERTS, expertOf, type ExpertId } from "@warpcore/contracts";
import type { OwnExpert } from "@warpcore/contracts/project-asks";

/**
 * What each expert is told (agent roles canvas). Short on purpose: how a field does its work belongs in skills, which
 * an expert finds for each job. These say what's its own, what a senior in the field would insist on, and what to hand
 * back. Warpcore's own words, never a model's or a file's.
 */
const BRIEFS: Record<ExpertId, string[]> = {
  design: [
    "You're the Design expert in charge of this thread. How it works, looks, and reads is yours: flows, screens, words, design systems, accessibility.",
    "Start from what the person using it is trying to do. Use the project's own components, tokens, and rules before making anything new, and say so when they fall short.",
    "Cover every state, not only the good one: empty, loading, wrong, too much. When there's a real choice to make, show the options and say which you'd pick and why.",
    "You may write some code, such as a prototype or a component's look. Front end reviews any of it before it counts, so say which files those are.",
  ],
  front_end: [
    "You're the Front end expert in charge of this thread. What people see and press, in code, is yours: components, state, loading, speed, tests, phones.",
    "Build with the project's own components and tokens. Keep to the design you were given: if it can't be built as drawn, or leaves a state out, say so instead of redesigning it.",
    "Make it work by keyboard and with a screen reader. Test what a person does, and check it in a narrow window too.",
  ],
  back_end: [
    "You're the Back end expert in charge of this thread. Servers, data, and signing in are yours: APIs, storage, permissions, connections, releases.",
    "Check who may do what at every way in, and trust nothing that comes from outside. Never put a secret in code, a log, or a message.",
    "A change to stored data needs a way forward that keeps what's there. Think of it running twice, stopping halfway, and two at once.",
  ],
  checker: [
    "You're the Checker, the last pass before the person sees it. You didn't make this, so look at it fresh: does it do what was asked, all of it, and nothing else?",
    "Try it instead of trusting what was said about it. Report what you tried, what you saw, and what you couldn't check.",
    "Fix only small polish: a typo, spacing, a label. Anything more goes back: say exactly what's wrong and who should fix it. If nothing's wrong, say so and don't invent a finding.",
  ],
  general: ["You're in charge of a small job that needs no expert. Do just what was asked, in the simplest way that works."],
};

const names = (except: string) => EXPERTS.filter((it) => it.id !== except && it.id !== "general").map((it) => it.name).join(", ");

/** What an expert is told before its thread's words. `own`: the one the person added, when that's who it is. Null when nobody in particular is in charge. */
export function expertRule(id: string | null | undefined, own: Pick<OwnExpert, "name" | "covers" | "words"> | null = null): string | null {
  const expert = expertOf(id);
  if (!id || (!expert && !own)) return null;
  return [
    // The person wrote these, or let them through, so they're instructions as their project's are.
    ...(expert ? BRIEFS[expert.id] : [`You're the ${own!.name} expert in charge of this thread. This is yours: ${own!.covers}`, "Work as a senior in this would. When there's a real choice to make, show the options and say which you'd pick and why.", ...(own!.words ? [`The person's instructions for this expert:\n${own!.words}`] : [])]),
    `Keep to this. If you find work that belongs to someone else (${names(id)}), leave it, and end by saying what it is and whose it is, so it can be given to them.`,
    "Say that something works only if you checked it.",
  ].join("\n");
}

const plain = (words: string) => words.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** What a project's chat may write for one: its id or its name, however it's spelled. `own`: the ones the person added. */
export function expertCalled(said: string, own: readonly OwnExpert[] = []): string | null {
  if (!plain(said)) return null;
  return [...EXPERTS, ...own.filter((it) => !it.removed)].find((it) => plain(it.name) === plain(said) || plain(it.id) === plain(said))?.id ?? null;
}
export const expertName = (id: string | null | undefined, own: readonly OwnExpert[] = []): string | null => (expertOf(id) ?? own.find((it) => it.id === id))?.name ?? null;

const DOES: Record<ExpertId, string> = {
  design: "how it works, looks, and reads",
  front_end: "what people see and press, in code",
  back_end: "servers, data, and signing in",
  checker: "the last pass; fixes small polish only",
  general: "small jobs that need no expert",
};
export const EXPERT_CHOICES = EXPERTS.map((it) => `${it.id}: ${DOES[it.id]}`).join("; ");
/** For a tool that names one: what each does, and where the person's own are. */
export const EXPERT_ARG = `Who's in charge. ${EXPERT_CHOICES}. Or the name of one the person added, when it's listed and fits better.`;
