import { z } from "zod";

/** A question's shape, apart from the reading of one (question.ts), so the app's first download carries only this. */
export const words = (max: number) => z.string().trim().min(1).max(max);
export const QuestionChoice = z.object({ label: words(40), /** What it does or means, in a few words. */ what: z.string().trim().max(120).optional() });
export const Question = z.object({ question: words(300), choices: z.array(QuestionChoice).min(2).max(5), recommended: z.string().trim().max(40).optional(), /** Answered by signing in to this integration; `why` says what needs it. Only the app writes it. */ signIn: z.object({ integration: z.string(), why: z.string() }).optional() });
export type Question = z.infer<typeof Question>;
