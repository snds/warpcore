import { z } from "zod";

/**
 * Combining two or more skills into one (canvas approved 2026-12-31, SEA-198). The request is a message like any other,
 * with the skills on a last line of their own, which the app shows as chips.
 */
const LINE = "Skills to combine: ";
const NAME = /^[\w.-]{1,80}(?::[\w.-]{1,80})?$/;
/** How far into the work's instructions the person's own request can reach. What's quoted comes later. */
const REQUEST_CHARS = 2_000;
export const MAX_COMBINED = 4;
export const COMBINE_WORDS = "Combine these two skills into one. Show me what each one loses.";

/** The names in a link or a message: real ones, once each. Null: fewer than two. */
export function skillNames(list: string): string[] | null {
  const names = [...new Set(list.split(",").map((it) => it.trim()).filter((it) => NAME.test(it)))].slice(0, MAX_COMBINED);
  return names.length > 1 ? names : null;
}
/** A request taken apart: its words, and the skills it's about. Null: it isn't one. */
export function combineOf(text: string): { words: string; skills: string[] } | null {
  const at = text.startsWith(LINE) ? 0 : text.slice(0, REQUEST_CHARS).indexOf(`\n\n${LINE}`);
  if (at < 0) return null;
  const skills = skillNames(text.slice(at).trimStart().slice(LINE.length).split("\n")[0]!);
  return skills && { words: text.slice(0, at), skills };
}
export const combineRequest = (words: string, skills: readonly string[]) => `${words}\n\n${LINE}${skills.join(", ")}`;
/** `release-notes` as a person reads it. */
export const skillTitle = (name: string) => {
  const words = name.split(":").at(-1)!.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const listed = (names: readonly string[]) => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`);
export const combineTitle = (skills: readonly string[]) => `One skill from ${listed(skills.map(skillTitle))}`;

/** One line an original had that the new skill doesn't have word for word. */
export const LeftOutLine = z.object({
  text: z.string(),
  /** Why, in a few words. Null: nobody said. */
  why: z.string().nullable(),
  kind: z.enum(["same", "chosen", "other"]),
  /** The other line it lost to is in the new skill, so one press swaps them. */
  swaps: z.boolean(),
  /** The person put it back, so it's in the new skill after all. */
  back: z.boolean(),
});
export type LeftOutLine = z.infer<typeof LeftOutLine>;

export const Combined = z.object({
  /** The new skill's name and file. */
  name: z.string(),
  path: z.string(),
  kept: z.number().int().nonnegative(),
  /** The new skill, line by line. `from`: the originals that have the line too. */
  lines: z.array(z.object({ text: z.string(), heading: z.boolean(), from: z.array(z.string()), chosen: z.boolean() })),
  /** Each original, with what it lost. `away`: agents no longer find it. */
  originals: z.array(z.object({ name: z.string(), path: z.string(), away: z.boolean(), left: z.array(LeftOutLine) })),
});
export type Combined = z.infer<typeof Combined>;

/** Put a line back, or leave it out again. */
export const ChangeCombined = z.object({ skill: z.string().max(200), text: z.string().max(20_000), back: z.boolean() }).strict();
export type ChangeCombined = z.infer<typeof ChangeCombined>;
