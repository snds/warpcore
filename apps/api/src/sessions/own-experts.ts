import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { MAX_OWN_EXPERTS, type OwnExpert, type SaveExpertRequest } from "@warpcore/contracts/project-asks";
import type { Db } from "../db/client";
import { experts } from "../db/schema";
import { expertCalled } from "./experts";

/** Experts the person added (agent roles canvas, "Experts in Settings"): one list for every project. */
export function createOwnExperts(db: Db) {
  const view = (it: typeof experts.$inferSelect): OwnExpert => ({ id: it.id, name: it.name, covers: it.covers, words: it.words, skills: it.skills, removed: it.removedAt !== null });
  /** All of them, oldest first, the removed ones too: chats still name those. */
  const list = async (ownerSub: string): Promise<OwnExpert[]> => (await db.select().from(experts).where(eq(experts.ownerSub, ownerSub)).orderBy(asc(experts.createdAt))).map(view);
  const mine = (ownerSub: string, id: string) => and(eq(experts.id, id), eq(experts.ownerSub, ownerSub));
  /** Why it can't be kept as this, or null. */
  function wrong(all: OwnExpert[], name: string, id: string | null): string | null {
    const others = all.filter((it) => it.id !== id && !it.removed);
    if (expertCalled(name, others)) return "Another expert has that name.";
    return others.length >= MAX_OWN_EXPERTS ? `You can add up to ${MAX_OWN_EXPERTS} experts.` : null;
  }
  return {
    list,

    async add(ownerSub: string, it: SaveExpertRequest, skills: string[] = []): Promise<OwnExpert | { wrong: string }> {
      const problem = wrong(await list(ownerSub), it.name, null);
      if (problem) return { wrong: problem };
      return view((await db.insert(experts).values({ ownerSub, ...it, skills }).returning())[0]!);
    },

    /** How many a chat has added since then. The person's own don't count. */
    addedSince: async (ownerSub: string, since: Date): Promise<number> => db.$count(experts, and(eq(experts.ownerSub, ownerSub), gt(experts.createdAt, since), sql`${experts.skills} <> '[]'::jsonb`)),

    /** Changes one, or brings it back. Null: it isn't theirs. */
    async save(ownerSub: string, id: string, it: SaveExpertRequest): Promise<OwnExpert | null | { wrong: string }> {
      const all = await list(ownerSub);
      if (!all.some((one) => one.id === id)) return null;
      const problem = wrong(all, it.name, id);
      if (problem) return { wrong: problem };
      const [row] = await db.update(experts).set({ ...it, removedAt: null, updatedAt: sql`now()` }).where(mine(ownerSub, id)).returning();
      return row ? view(row) : null;
    },

    /** It can't be picked any more. Chats it's in charge of go on as they are. */
    async remove(ownerSub: string, id: string): Promise<OwnExpert | null> {
      const [row] = await db.update(experts).set({ removedAt: sql`now()` }).where(and(mine(ownerSub, id), isNull(experts.removedAt))).returning();
      return row ? view(row) : null;
    },
  };
}
export type OwnExperts = ReturnType<typeof createOwnExperts>;
