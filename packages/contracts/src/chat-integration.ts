import { z } from "zod";

/** An integration a chat has used, and whether the person left it out since. Naming it brings it back. `kinds` are the parts it used. */
export const ChatIntegration = z.object({ id: z.string(), name: z.string(), kinds: z.array(z.string()), out: z.boolean().default(false) });
export type ChatIntegration = z.infer<typeof ChatIntegration>;

/**
 * A tool or skill a chat has besides its project's (add-by-hand canvas, approved 2026-12-31): put there by the person,
 * or a skill its agent found. `id` is an app's address, an integration's id, or a skill's name. `out`: the person took
 * out what the agent found, so the agent leaves it alone here.
 */
export const AddedKind = z.enum(["app", "integration", "skill"]);
export type AddedKind = z.infer<typeof AddedKind>;
export const AddedTool = z.object({ kind: AddedKind, id: z.string(), name: z.string(), by: z.enum(["you", "agent"]), out: z.boolean().default(false) });
export type AddedTool = z.infer<typeof AddedTool>;
export const ADDED_MAX = 30;

/** Whether the person put it in this chat themselves. What an agent found counts for nothing here. */
export const addedByHand = (added: readonly AddedTool[] | null | undefined, kind: AddedKind, id: string): boolean => added?.some((it) => it.kind === kind && it.id === id && it.by === "you" && !it.out) ?? false;
