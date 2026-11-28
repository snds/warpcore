import { and, asc, desc, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { searchWords, type Doc, type DocKind, type LibraryItem, type LibraryPage } from "@warpcore/contracts";
import { htmlBlocksIn } from "@warpcore/contracts/html-blocks";
import type { Db } from "../db/client";
import { docs, messages, searchVector, sessions } from "../db/schema";
import { createProjectStore } from "../projects/store";
import { snippetFor } from "../sessions/store";
import { textOfState } from "./text";

export const LIBRARY_PAGE = 100;

const COLUMNS = { id: docs.id, sessionId: docs.sessionId, projectId: docs.projectId, kind: docs.kind, title: docs.title, createdAt: docs.createdAt, updatedAt: docs.updatedAt };

const toDoc = (row: { id: string; sessionId: string | null; projectId: string; kind: DocKind; title: string; createdAt: Date; updatedAt: Date }): Doc => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

/**
 * Canvases and notes, each with its owner and project (D17), and the conversation it was made in while that
 * exists. As with sessions, someone else's looks exactly like one that doesn't exist.
 */
export function createDocStore(db: Db) {
  const ownedSession = (ownerSub: string, sessionId: string) => and(eq(sessions.id, sessionId), eq(sessions.ownerSub, ownerSub));

  /** Whether it's this owner's. Anything that takes a doc's id asks this first. */
  const owns = async (ownerSub: string, id: string) => {
    const [row] = await db.select({ id: docs.id }).from(docs).where(and(eq(docs.id, id), eq(docs.ownerSub, ownerSub)));
    return Boolean(row);
  };
  const projectStore = createProjectStore(db);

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
      const [session] = await db.select({ id: sessions.id, projectId: sessions.projectId }).from(sessions).where(ownedSession(ownerSub, sessionId));
      if (!session) return null;
      const projectId = session.projectId ?? (await projectStore.unsorted(ownerSub)).id;
      const [row] = await db.insert(docs).values({ ownerSub, projectId, sessionId, title, kind }).returning(COLUMNS);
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

    /**
     * One doc by its id, with its chat's title: the Library's row for it, under the Library's rule (the
     * owner's only). `null` for another viewer's, exactly as for one that doesn't exist.
     */
    async get(ownerSub: string, id: string): Promise<LibraryItem | null> {
      const [row] = await db
        .select({ ...COLUMNS, sessionTitle: sessions.title })
        .from(docs)
        .leftJoin(sessions, eq(sessions.id, docs.sessionId))
        .where(and(eq(docs.id, id), eq(docs.ownerSub, ownerSub)));
      if (!row) return null;
      const { sessionTitle, ...doc } = row;
      return { ...toDoc(doc), sessionTitle, snippet: null };
    },

    /** Across every conversation, newest first. A search matches a title or what's written, every word of it. */
    async library(ownerSub: string, opts: { q?: string; kind?: DocKind; before?: string } = {}): Promise<LibraryItem[]> {
      const words = opts.q === undefined ? [] : searchWords(opts.q);
      // Only punctuation was typed. That's a search for nothing, not a list of everything.
      if (opts.q !== undefined && words.length === 0) return [];
      // Only letters and numbers get this far. Every word matches as a prefix, for someone still typing.
      const query = sql`to_tsquery('simple', ${words.map((w) => `'${w}':*`).join(" & ")})`;
      const rows = await db
        .select({ ...COLUMNS, sessionTitle: sessions.title, text: docs.text })
        .from(docs)
        .leftJoin(sessions, eq(sessions.id, docs.sessionId))
        .where(
          and(
            eq(docs.ownerSub, ownerSub),
            opts.kind ? eq(docs.kind, opts.kind) : undefined,
            opts.before ? lt(docs.updatedAt, new Date(opts.before)) : undefined,
            words.length ? or(sql`${searchVector(docs.title)} @@ ${query}`, sql`${searchVector(docs.text)} @@ ${query}`) : undefined,
          ),
        )
        .orderBy(desc(docs.updatedAt), desc(docs.id))
        .limit(LIBRARY_PAGE);
      return rows.map(({ text, sessionTitle, ...row }) => {
        const lower = text?.toLowerCase() ?? "";
        const matched = text && words.some((w) => lower.includes(w));
        return { ...toDoc(row), sessionTitle, snippet: matched ? snippetFor(text, words) : null };
      });
    },

    /**
     * G6: the HTML pages chats made, newest first, the Library's third kind. A page is a fenced `html`
     * block in a finished reply, read the way the chat draws it, so its `n` matches the chat's.
     * A reply can hold several, so a page of replies can give a few more than 100.
     */
    async pages(ownerSub: string, opts: { before?: string } = {}): Promise<{ items: LibraryPage[]; more: boolean }> {
      const rows = await db
        .select({ sessionId: messages.sessionId, seq: messages.seq, content: messages.content, createdAt: messages.createdAt, sessionTitle: sessions.title, projectId: sessions.projectId })
        .from(messages)
        .innerJoin(sessions, eq(sessions.id, messages.sessionId))
        .where(
          and(
            eq(sessions.ownerSub, ownerSub),
            eq(messages.role, "assistant"),
            eq(messages.status, "complete"),
            // Cheap first pass in the database; the parser decides.
            sql`${messages.content} ilike '%html%'`,
            opts.before ? lt(messages.createdAt, new Date(opts.before)) : undefined,
          ),
        )
        .orderBy(desc(messages.createdAt), desc(messages.seq))
        .limit(LIBRARY_PAGE);
      const items = rows.flatMap((row) =>
        htmlBlocksIn(row.content)
          .filter((block) => block.closed)
          .map((block, at) => ({
            sessionId: row.sessionId,
            sessionTitle: row.sessionTitle,
            projectId: row.projectId,
            seq: row.seq,
            n: at + 1,
            title: block.title,
            lines: block.lines,
            createdAt: row.createdAt.toISOString(),
          })),
      );
      // A full page of replies means there may be older ones; the next read starts before the last.
      return { items, more: rows.length === LIBRARY_PAGE };
    },

    /** Docs saved before their text was kept. Once this has run, every save keeps it current. */
    async backfillText(): Promise<number> {
      const rows = await db.select({ id: docs.id, state: docs.state }).from(docs).where(and(isNotNull(docs.state), isNull(docs.text)));
      let filled = 0;
      for (const row of rows) {
        try {
          await db.update(docs).set({ text: textOfState(row.state!) }).where(eq(docs.id, row.id));
          filled += 1;
        } catch {
          // One unreadable doc shouldn't stop the API starting. It stays out of search until it's next saved.
          console.error("doc text not filled in");
        }
      }
      return filled;
    },

    /** The sync server's side. It has already checked who's asking, in `owns`. */
    async loadState(id: string): Promise<Uint8Array | null> {
      const [row] = await db.select({ state: docs.state }).from(docs).where(eq(docs.id, id));
      return row?.state ?? null;
    },

    /** Writes nothing if the doc has been deleted since. */
    async saveState(id: string, state: Uint8Array, text?: string): Promise<void> {
      await db.update(docs).set({ state, text: text ?? textOfState(state), updatedAt: sql`now()` }).where(eq(docs.id, id));
    },
  };
}

export type DocStore = ReturnType<typeof createDocStore>;
