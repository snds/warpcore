import { and, asc, desc, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { DOC_CHANGES, MADE_TEXT, searchWords, type Doc, type DocChange, type DocKind, type LibraryItem, type LibraryPage, type MadeItem, type UpdateDocRequest } from "@warpcore/contracts";
import { htmlBlocksIn } from "@warpcore/contracts/html-blocks";
import type { Db } from "../db/client";
import { docs, docVersions, messages, projects, searchVector, sessions } from "../db/schema";
import { createProjectStore } from "../projects/store";
import { snippetFor } from "../sessions/store";
import { textOfState } from "./text";

export const LIBRARY_PAGE = 100;

/** Saves this close to a sitting's last one fold into it, so the Changes tab lists sittings, not keystrokes. */
export const SITTING_MS = 10 * 60_000;
/** How many sittings a doc keeps. Older ones go. */
export const KEPT_VERSIONS = 50;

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

    /** A doc made on its own, in no chat yet: it waits in Unsorted until it's put in one. */
    async createLoose(ownerSub: string, title: string, kind: DocKind = "canvas"): Promise<Doc> {
      const projectId = (await projectStore.unsorted(ownerSub)).id;
      const [row] = await db.insert(docs).values({ ownerSub, projectId, sessionId: null, title, kind }).returning(COLUMNS);
      return toDoc(row!);
    },

    /**
     * Its title, its kind, or its chat. Put in a chat, it takes that chat's project; taken out of one, it stays in
     * the project it's in. A work doc only moves to another work chat, so its words never cross to a side where a
     * cloud model could be given them ("work_side").
     */
    async update(ownerSub: string, id: string, change: UpdateDocRequest): Promise<Doc | "work_side" | null> {
      const [now] = await db
        .select({ sessionId: docs.sessionId, chatSide: sessions.partition, projectSide: projects.partition })
        .from(docs)
        .innerJoin(projects, eq(projects.id, docs.projectId))
        .leftJoin(sessions, eq(sessions.id, docs.sessionId))
        .where(and(eq(docs.id, id), eq(docs.ownerSub, ownerSub)));
      if (!now) return null;
      let place: { sessionId: string | null; projectId?: string } | null = null;
      if (change.sessionId !== undefined && change.sessionId !== now.sessionId) {
        const [chat] = change.sessionId ? await db.select({ projectId: sessions.projectId, side: sessions.partition }).from(sessions).where(ownedSession(ownerSub, change.sessionId)) : [];
        if (change.sessionId && !chat) return null;
        if ((now.chatSide === "work" || now.projectSide === "work") && chat?.side !== "work") return "work_side";
        place = chat ? { sessionId: change.sessionId, projectId: chat.projectId ?? (await projectStore.unsorted(ownerSub)).id } : { sessionId: null };
      }
      const [row] = await db
        .update(docs)
        .set({ ...(change.title !== undefined && { title: change.title }), ...(change.kind !== undefined && { kind: change.kind }), ...place, updatedAt: sql`now()` })
        .where(eq(docs.id, id))
        .returning(COLUMNS);
      return row ? toDoc(row) : null;
    },

    /** Removes a doc only while nothing has been written in it: one opened with New doc and left as it was. */
    async removeIfEmpty(ownerSub: string, id: string): Promise<boolean> {
      const rows = await db
        .delete(docs)
        .where(and(eq(docs.id, id), eq(docs.ownerSub, ownerSub), sql`coalesce(btrim(${docs.text}), '') = ''`))
        .returning({ id: docs.id });
      return rows.length > 0;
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

    /**
     * What a project made, newest first: its canvases and notes with something in them, and the pages its
     * chats' replies hold. A page made again under the same name in the same chat is one thing, its latest.
     */
    async made(ownerSub: string, projectId: string): Promise<MadeItem[]> {
      const [written, replies] = await Promise.all([
        db
          .select({ id: docs.id, sessionId: docs.sessionId, kind: docs.kind, title: docs.title, text: sql<string>`left(btrim(${docs.text}), ${MADE_TEXT})`, updatedAt: docs.updatedAt })
          .from(docs)
          .where(and(eq(docs.ownerSub, ownerSub), eq(docs.projectId, projectId), sql`btrim(coalesce(${docs.text}, '')) <> ''`))
          .orderBy(desc(docs.updatedAt), desc(docs.id))
          .limit(LIBRARY_PAGE),
        db
          .select({ sessionId: messages.sessionId, seq: messages.seq, content: messages.content, createdAt: messages.createdAt })
          .from(messages)
          .innerJoin(sessions, eq(sessions.id, messages.sessionId))
          .where(
            and(
              eq(sessions.ownerSub, ownerSub),
              eq(sessions.projectId, projectId),
              eq(messages.role, "assistant"),
              eq(messages.status, "complete"),
              sql`${messages.content} ilike '%html%'`,
            ),
          )
          .orderBy(desc(messages.createdAt), desc(messages.seq))
          .limit(LIBRARY_PAGE),
      ]);
      const seen = new Set<string>();
      const pages = replies.flatMap((row) =>
        htmlBlocksIn(row.content)
          .map((block, at) => ({ block, n: at + 1 }))
          .filter(({ block }) => {
            const name = `${row.sessionId}:${block.title}`;
            // "Page" is what a page with no name of its own is called, so two of those aren't the same thing.
            if (!block.closed || (block.title !== "Page" && seen.has(name))) return false;
            seen.add(name);
            return true;
          })
          .map(({ block, n }): MadeItem => ({ kind: "page", sessionId: row.sessionId, seq: row.seq, n, title: block.title, at: row.createdAt.toISOString() })),
      );
      return [...written.map(({ updatedAt, ...doc }): MadeItem => ({ ...doc, at: updatedAt.toISOString() })), ...pages].sort((a, b) => b.at.localeCompare(a.at)).slice(0, LIBRARY_PAGE);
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

    /**
     * Writes nothing if the doc has been deleted since. When what it says changed, the Changes tab's record
     * follows: the sitting under way takes the new text, or a new sitting starts after SITTING_MS. A doc
     * saved before the record began gets its old text as the first sitting, so its first change shows.
     */
    async saveState(id: string, state: Uint8Array, text?: string, now = new Date()): Promise<void> {
      const said = text ?? textOfState(state);
      await db.transaction(async (tx) => {
        const [before] = await tx.select({ text: docs.text, updatedAt: docs.updatedAt }).from(docs).where(eq(docs.id, id)).for("update");
        if (!before) return;
        await tx.update(docs).set({ state, text: said, updatedAt: now }).where(eq(docs.id, id));
        if ((before.text ?? "") === said) return;
        const [last] = await tx.select({ id: docVersions.id, savedAt: docVersions.savedAt }).from(docVersions).where(eq(docVersions.docId, id)).orderBy(desc(docVersions.savedAt)).limit(1);
        if (!last && before.text) await tx.insert(docVersions).values({ docId: id, text: before.text, createdAt: before.updatedAt, savedAt: before.updatedAt });
        if (last && now.getTime() - last.savedAt.getTime() < SITTING_MS) {
          await tx.update(docVersions).set({ text: said, savedAt: now }).where(eq(docVersions.id, last.id));
          return;
        }
        await tx.insert(docVersions).values({ docId: id, text: said, createdAt: now, savedAt: now });
        // Past KEPT_VERSIONS, the oldest go.
        const kept = tx.select({ id: docVersions.id }).from(docVersions).where(eq(docVersions.docId, id)).orderBy(desc(docVersions.savedAt)).limit(KEPT_VERSIONS);
        await tx.delete(docVersions).where(and(eq(docVersions.docId, id), sql`${docVersions.id} not in ${kept}`));
      });
    },

    /** The Changes tab's record, newest first. `null` for another viewer's, exactly as for one that doesn't exist. */
    async changes(ownerSub: string, id: string): Promise<DocChange[] | null> {
      if (!(await owns(ownerSub, id))) return null;
      const rows = await db.select({ savedAt: docVersions.savedAt, text: docVersions.text }).from(docVersions).where(eq(docVersions.docId, id)).orderBy(desc(docVersions.savedAt)).limit(DOC_CHANGES);
      return rows.map((row) => ({ savedAt: row.savedAt.toISOString(), text: row.text }));
    },
  };
}

export type DocStore = ReturnType<typeof createDocStore>;
