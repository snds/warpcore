import { z } from "zod";
import { Question, QuestionChoice, words } from "./question-shape";

export { Question, QuestionChoice } from "./question-shape";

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
  // A model can't ask for a sign-in by writing one here.
  const { recommended, signIn: _, ...rest } = read.data;
  return recommended && rest.choices.some((it) => it.label === recommended) ? { ...rest, recommended } : rest;
}

/** The question a message asks, by the calls kept on it. */
export function questionIn(toolCalls: readonly { id: string; name: string; arguments: string }[] | null | undefined): (Question & { callId: string }) | null {
  const call = toolCalls?.find((it) => it.name === ASK_PERSON_TOOL || it.name === SIGN_IN_TOOL);
  if (!call) return null;
  try {
    const args: unknown = JSON.parse(call.arguments);
    if (call.name === SIGN_IN_TOOL) {
      const ask = SignInAsk.safeParse(args).data;
      return ask ? { ...signInQuestion(ask), callId: call.id } : null;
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
