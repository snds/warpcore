import { z } from "zod";

/** A question's shape, apart from the reading of one (question.ts), so the app's first download carries only this. */
export const words = (max: number) => z.string().trim().min(1).max(max);
export const QuestionChoice = z.object({ label: words(40), /** What it does or means, in a few words. */ what: z.string().trim().max(120).optional() });
/** An account a chat can't go on without. `account`: that one, signed in again. `had`: the ones there when it was asked. */
export const ConnectNeed = z.object({ app: z.string().max(2048), name: z.string(), why: words(120), account: z.object({ id: z.string(), name: z.string() }).optional(), had: z.array(z.string()) });
export type ConnectNeed = z.infer<typeof ConnectNeed>;
export const ConnectAsk = z.object({ needs: z.array(ConnectNeed).min(1).max(4), project: z.string().nullable() });
export type ConnectAsk = z.infer<typeof ConnectAsk>;
export const Question = z.object({ question: words(300), choices: z.array(QuestionChoice).min(2).max(5), recommended: z.string().trim().max(40).optional(), /** Answered by signing in to this integration; `why` says what needs it. Only the app writes it. */ signIn: z.object({ integration: z.string(), why: z.string() }).optional(), /** Answered by connecting these. Only the app writes it. */ connect: ConnectAsk.optional() });
export type Question = z.infer<typeof Question>;
