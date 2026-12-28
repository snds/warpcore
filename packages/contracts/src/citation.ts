import { z } from "zod";

/**
 * The smallest part of the brain's contract (T2.2): an item's id and a citation of its lines. Its own file, so a
 * message (which carries the citations its reply used, T2.6) doesn't bring the rest of the brain's contract with it.
 */

/** A stable id the brain gives an item (a note, a rule, a decision): the same item always has the same id (D16). */
export const BrainItemId = z.string().min(1).max(200);
export type BrainItemId = z.infer<typeof BrainItemId>;

/** One cited stretch of an item: where it is, its text, and a hash of the item as it was read. */
export const Citation = z.object({
  itemId: BrainItemId,
  /** The project it belongs to, or null for the person's own memory outside any project. */
  projectId: z.string().nullable(),
  path: z.string(),
  lines: z.object({ from: z.number().int().positive(), to: z.number().int().positive() }),
  text: z.string(),
  /** The item's content hash when it was read, so a later change can be seen (TS24). */
  hash: z.string(),
});
export type Citation = z.infer<typeof Citation>;

/** A citation as a message keeps it: with its project's name when that isn't the chat's own (T7). */
export const MessageSource = Citation.extend({ project: z.string().optional() });
export type MessageSource = z.infer<typeof MessageSource>;
