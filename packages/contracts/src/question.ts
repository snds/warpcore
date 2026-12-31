import { z } from "zod";
import { ConnectAsk, Question, QuestionChoice, words } from "./question-shape";

export { ConnectAsk, ConnectNeed, Question, QuestionChoice } from "./question-shape";

/**
 * One question for the person, with choices to press (coordination canvas, "Answers"). The model asks it with a tool,
 * and it's kept on its message, so every place that shows the chat's question draws the same one, and it's answered
 * once. "Something else" is always the app's own last choice, never the model's.
 */
export const ASK_PERSON_TOOL = "ask_person";

/** The app's own question, when an integration a reply uses needs an account. Its call keeps a `SignInAsk`. */
export const SIGN_IN_TOOL = "sign_in_to_integration";
export const SignInAsk = z.object({ integration: z.string(), name: z.string(), why: z.string() });
export type SignInAsk = z.infer<typeof SignInAsk>;
/** What the chat is told once the browser is done. */
export const SIGNED_IN = "Signed in";
export const NOT_NOW = "Not now";
const signInQuestion = ({ integration, name, why }: SignInAsk): Question => ({ question: `Sign in to ${name}?`, choices: [{ label: SIGNED_IN }, { label: NOT_NOW }], signIn: { integration, why } });

/** The app's own question, when work needs accounts that aren't there. Everything missing is asked for at once. */
export const CONNECT_TOOL = "ask_to_connect";
export const CONNECTED = "Connected";
/** The person has it and the project doesn't: give it to the project, or to this chat alone. */
export const USE_IT = "Use it";
export const onlyHere = (thread: boolean | undefined) => (thread ? "Only in this thread" : "Only in this chat");
export const GO_ON = "Start with what it can reach";
const COUNT = ["", "One", "Two", "Three", "Four"];
export const connectVerb = ({ account, had, outOf }: Pick<ConnectAsk["needs"][number], "account" | "had" | "outOf">) => (outOf ? USE_IT : account ? "Reconnect" : had.length ? "Add account" : "Connect");
function connectQuestion(ask: ConnectAsk): Question {
  const [first] = ask.needs;
  const one = ask.needs.length === 1;
  if (one && first!.outOf) return { question: `Use ${first!.name} in ${first!.outOf}?`, choices: [{ label: USE_IT }, { label: onlyHere(ask.thread) }, { label: NOT_NOW }], recommended: USE_IT, connect: ask };
  const question = !one ? `${COUNT[ask.needs.length]} connections are missing for this` : first!.account ? `Reconnect ${first!.name}?` : first!.had.length ? `Add another ${first!.name} account?` : `Connect ${first!.name}?`;
  return { question, choices: [{ label: CONNECTED }, ...(one ? [] : [{ label: GO_ON }]), { label: NOT_NOW }], connect: ask };
}

/** The app's own question, when a job needs a field nobody has skills for. Its call keeps a `SkillOffer`. */
export const OFFER_SKILLS_TOOL = "offer_skills";
export const SkillOffer = z.object({ offer: z.string().uuid(), field: words(40) });
export const MAKE_SKILLS = "Make them";
const offerQuestion = ({ field }: z.infer<typeof SkillOffer>): Question => ({ question: `There are no skills for ${field} yet. Make some?`, choices: [{ label: MAKE_SKILLS }, { label: NOT_NOW }] });

const ELSE = /^(something else|other|none of (these|the above)|somewhere else)\.?$/i;

/** A question as a model wrote it. Null when it has no two choices to press. */
export function readQuestion(raw: unknown): Question | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { choices } = raw as { choices?: unknown };
  const seen = new Set<string>();
  const kept = (Array.isArray(choices) ? choices : [])
    // A local model often writes plain strings.
    .map((it) => QuestionChoice.safeParse(typeof it === "string" ? { label: it } : it).data)
    .filter((it) => it && !ELSE.test(it.label) && !seen.has(it.label) && seen.add(it.label))
    .slice(0, 5);
  const read = Question.safeParse({ ...raw, choices: kept });
  if (!read.success) return null;
  // A model can't ask for a sign-in or a connection by writing one here.
  const { recommended, signIn: _, connect: _c, ...rest } = read.data;
  return recommended && rest.choices.some((it) => it.label === recommended) ? { ...rest, recommended } : rest;
}

/** The question a message asks, by the calls kept on it. */
export function questionIn(toolCalls: readonly { id: string; name: string; arguments: string }[] | null | undefined): (Question & { callId: string }) | null {
  const call = toolCalls?.find((it) => it.name === ASK_PERSON_TOOL || it.name === SIGN_IN_TOOL || it.name === CONNECT_TOOL || it.name === OFFER_SKILLS_TOOL);
  if (!call) return null;
  try {
    const args: unknown = JSON.parse(call.arguments);
    if (call.name === SIGN_IN_TOOL) {
      const ask = SignInAsk.safeParse(args).data;
      return ask ? { ...signInQuestion(ask), callId: call.id } : null;
    }
    if (call.name === CONNECT_TOOL) {
      const ask = ConnectAsk.safeParse(args).data;
      return ask ? { ...connectQuestion(ask), callId: call.id } : null;
    }
    if (call.name === OFFER_SKILLS_TOOL) {
      const offer = SkillOffer.safeParse(args).data;
      return offer ? { ...offerQuestion(offer), callId: call.id } : null;
    }
    const question = readQuestion(args);
    return question && { ...question, callId: call.id };
  } catch {
    return null;
  }
}

/** POST /api/sessions/:id/answers. One of the question's choices, or the person's own words. */
export const AnswerQuestionRequest = z.union([
  z.object({ callId: words(200), choice: words(40) }).strict(),
  z.object({ callId: words(200), words: z.string().trim().min(1).max(100_000).refine((v) => !v.includes("\u0000")) }).strict(),
]);
export type AnswerQuestionRequest = z.infer<typeof AnswerQuestionRequest>;
