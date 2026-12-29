import { z } from "zod";

/**
 * A chat read these parts, each a clear risk added as a locked copy, so it has limits from then on: what it read stays in
 * the chat. `since` is the last message before it did. `dropped`: this chat goes on from one that did, without them.
 */
export const ChatLimits = z.object({ parts: z.array(z.string()), since: z.number().int().nonnegative(), dropped: z.boolean().default(false) });
export type ChatLimits = z.infer<typeof ChatLimits>;

/** An integration a chat has used, and whether the person left it out since. Naming it brings it back. `kinds` are the parts it used. */
export const ChatIntegration = z.object({ id: z.string(), name: z.string(), kinds: z.array(z.string()), out: z.boolean().default(false), limits: ChatLimits.optional() });
export type ChatIntegration = z.infer<typeof ChatIntegration>;

type Used = { integrations?: readonly ChatIntegration[] | null };
/** The locked parts a chat has read, by name. Leaving an integration out later doesn't unread them. */
export const limitedBy = (chat: Used): string[] => (chat.integrations ?? []).flatMap((it) => (it.limits && !it.limits.dropped ? it.limits.parts : []));
/** The locked parts it goes on without, by name. */
export const droppedIn = (chat: Used): string[] => (chat.integrations ?? []).flatMap((it) => (it.limits?.dropped ? it.limits.parts : []));
/** What it uses now. One it only goes on without isn't. */
export const usedIn = (chat: Used): ChatIntegration[] => (chat.integrations ?? []).filter((it) => !it.out && it.kinds.length > 0);

/** What a chat had, with what it uses now. Limits are only ever added to. */
export function withUsed(had: readonly ChatIntegration[], used: readonly ChatIntegration[]): ChatIntegration[] {
  const joined = (before: ChatIntegration, now: ChatIntegration): ChatIntegration => {
    const both = [before.limits, now.limits].filter((it) => it !== undefined);
    if (both.length === 0) return now;
    const read = both.filter((it) => !it.dropped);
    const from = read.length ? read : both;
    return { ...now, limits: { parts: [...new Set(from.flatMap((it) => it.parts))], since: Math.min(...from.map((it) => it.since)), dropped: read.length === 0 } };
  };
  return [...had.map((it) => { const now = used.find((u) => u.id === it.id); return now ? joined(it, now) : it; }), ...used.filter((u) => !had.some((it) => it.id === u.id))];
}
