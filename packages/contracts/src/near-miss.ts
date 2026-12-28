import { z } from "zod";

/** The question whether a term means an integration, kept on the reply it came with as a call by this name. */
export const NEAR_MISS_CALL = "integration_near_miss";
export const NearMissAnswer = z.enum(["always", "once", "no"]);
export type NearMissAnswer = z.infer<typeof NearMissAnswer>;
export const NearMiss = z.object({ term: z.string(), phrase: z.string(), integration: z.string(), name: z.string(), answer: NearMissAnswer.optional() });
export type NearMiss = z.infer<typeof NearMiss>;

export function readNearMiss(call: { name: string; arguments: string }): NearMiss | null {
  if (call.name !== NEAR_MISS_CALL) return null;
  try {
    return NearMiss.safeParse(JSON.parse(call.arguments)).data ?? null;
  } catch {
    return null;
  }
}

/** POST /api/sessions/:id/near-miss */
export const AnswerNearMissRequest = z.object({ callId: z.string().min(1).max(200), answer: NearMissAnswer }).strict();
export type AnswerNearMissRequest = z.infer<typeof AnswerNearMissRequest>;
