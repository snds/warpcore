import { and, asc, eq, sql } from "drizzle-orm";
import type { Doc, DocKind } from "@warpcore/contracts";
import type { Db } from "../db/client";
import { docs, sessions } from "../db/schema";

const COLUMNS = { id: docs.id, sessionId: docs.sessionId, kind: docs.kind, title: docs.title, createdAt: docs.createdAt, updatedAt: docs.updatedAt };

const toDoc = (row: { id: string; sessionId: string; kind: DocKind; title: string; createdAt: Date; updatedAt: Date }): Doc => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

/**
 * Canvases, each belonging to one conversation, and through it to one owner. As with sessions, someone
 * else's looks exactly like one that doesn't exist.
 */
export function createDocStore(db: Db) {
  const ownedSession = (ownerSub: string, sessionId: string) => and(eq(sessions.id, sessionId), eq(sessions.ownerSub, ownerSub));

  /** Whether it's this owner's. Anything that takes a doc's id asks this first. */
  const owns = async (ownerSub: string, id: string) => {
    const [row] = await db
      .select({ id: docs.id })
      .from(docs)
      .innerJoin(sessions, eq(sessions.id, docs.sessionId))
      .where(and(eq(docs.id, id), eq(sessions.ownerSub, ownerSub)));
    return Boolean(row);
  };

  return {
    owns,

    /** Oldest first, so they don't change places as they're edited. `null` if the conversation isn't the owner's. */
    async list(ownerSub: string, sessionId: string): Promise<Doc[] | null> {
      const [session] = await db.select({ id: sessions.id }).from(sessions).where(ownedSession(ownerSub, sessionId));
      if (!session) return null;
      const rows = await db.select(COLUMNS).from(docs).where(eq(docs.sessionId, sessionId)).orderBy(asc(docs.createdAt), asc(docs.id));
      return rows.map(toDoc);
    },

    async create(ownerSub: string, sessionId: string, title: string, kind: DocKind = "canvas"): Promise<Doc | null> {
      const [session] = await db.select({ id: sessions.id }).from(sessions).where(ownedSession(ownerSub, sessionId));
      if (!session) return null;
      const [row] = await db.insert(docs).values({ sessionId, title, kind }).returning(COLUMNS);
      return toDoc(row!);
    },

    async rename(ownerSub: string, id: string, title: string): Promise<Doc | null> {
      if (!(await owns(ownerSub, id))) return null;
      const [row] = await db.update(docs).set({ title, updatedAt: sql`now()` }).where(eq(docs.id, id)).returning(COLUMNS);
      return row ? toDoc(row) : null;
    },

    async remove(ownerSub: string, id: string): Promise<boolean> {
      if (!(await owns(ownerSub, id))) return false;
      const rows = await db.delete(docs).where(eq(docs.id, id)).returning({ id: docs.id });
      return rows.length > 0;
    },

    /** The sync server's side. It has already checked who's asking, in `owns`. */
    async loadState(id: string): Promise<Uint8Array | null> {
      const [row] = await db.select({ state: docs.state }).from(docs).where(eq(docs.id, id));
      return row?.state ?? null;
    },

    /** Writes nothing if the doc has been deleted since. */
    async saveState(id: string, state: Uint8Array): Promise<void> {
      await db.update(docs).set({ state, updatedAt: sql`now()` }).where(eq(docs.id, id));
    },
  };
}

export type DocStore = ReturnType<typeof createDocStore>;
