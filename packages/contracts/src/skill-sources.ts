import { z } from "zod";

/**
 * Skill sources (Synapse's skill sources design, 2026-12-21): what the workspace has adopted from its sources, and
 * changes to it. Warpcore asks the sources engine: Synapse's service when it's beside the server, else the
 * standalone `sy-sources`. Every change comes back as a proposal that writes nothing until the person applies it.
 */

/** Where an adopted item is in its lifecycle. Active means agents can load it; parked is off with no update checks. */
export const SkillState = z.enum(["active", "parked", "archived", "deleted"]);
export type SkillState = z.infer<typeof SkillState>;

export const SkillItem = z.object({
  source: z.string(),
  /** The item's key in its source. */
  item: z.string(),
  name: z.string(),
  kind: z.string(),
  state: SkillState,
  /** Its source was disconnected: it keeps working, with no update checks. */
  detached: z.boolean(),
  /** Where its copy is in the workspace; none for a linked item. */
  path: z.string().nullable(),
});
export type SkillItem = z.infer<typeof SkillItem>;

/** GET /api/skill-sources. `engine` is null when neither Synapse nor `sy-sources` is on this server. */
export const SkillSourcesResponse = z.object({
  engine: z.enum(["synapse", "standalone"]).nullable(),
  sources: z.array(z.object({ id: z.string(), kind: z.string(), location: z.string(), muted: z.boolean() })),
  items: z.array(SkillItem),
});
export type SkillSourcesResponse = z.infer<typeof SkillSourcesResponse>;

/** POST /api/skill-sources/add and /remove. */
export const SkillChangeRequest = z.object({ source: z.string().min(1).max(200), item: z.string().min(1).max(500) });
export type SkillChangeRequest = z.infer<typeof SkillChangeRequest>;

/** A saved proposal: what it is and the files it changes. Nothing is written until it's applied. */
export const SkillProposal = z.object({
  id: z.string(),
  title: z.string(),
  why: z.string(),
  state: z.string(),
  files: z.array(z.string()),
});
export type SkillProposal = z.infer<typeof SkillProposal>;

/**
 * A change's answer. `proposal` is null when nothing would change. `consent` lists what the adopt gate asks the
 * person about (hooks, MCP servers, scripts), and `blocked` why it stops: then there's no proposal, and the ask
 * card shows these instead.
 */
export const SkillChangeResponse = z.object({
  proposal: SkillProposal.nullable(),
  consent: z.array(z.string()).default([]),
  blocked: z.array(z.string()).default([]),
});
export type SkillChangeResponse = z.infer<typeof SkillChangeResponse>;
