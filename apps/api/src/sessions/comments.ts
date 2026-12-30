import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { ApiError } from "@warpcore/contracts";
import { type Comment, CommentChange, NewNote } from "@warpcore/contracts/session-requests";
import type { AccessVariables } from "../access";
import type { Db } from "../db/client";
import { comments, messages, sessions } from "../db/schema";

/** Past this many in one chat, the oldest are only in the chat itself. */
const MOST = 1_000;

/** Comments on what a chat makes: the person's notes, and the messages they sent about a line. Always through the chat's owner. */
export function createCommentStore(db: Db) {
  const mine = async (ownerSub: string, sessionId: string) => {
    const [row] = await db.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.id, sessionId), eq(sessions.ownerSub, ownerSub)));
    return row !== undefined;
  };
  const one = (sessionId: string, id: string) => and(eq(comments.id, id), eq(comments.sessionId, sessionId));

  const store = {
    /** Oldest first. Null if the chat isn't theirs. */
    async list(ownerSub: string, sessionId: string): Promise<Comment[] | null> {
      if (!(await mine(ownerSub, sessionId))) return null;
      const [rows, said] = await Promise.all([
        db.select().from(comments).where(eq(comments.sessionId, sessionId)).orderBy(asc(comments.createdAt)).limit(MOST),
        db.select({ id: messages.id, about: messages.about, body: messages.content, at: messages.createdAt }).from(messages).where(and(eq(messages.sessionId, sessionId), isNotNull(messages.about))).orderBy(asc(messages.seq)).limit(MOST),
      ]);
      const sent = rows.flatMap((it) => it.messageId ?? []);
      const there = new Set(sent.length ? (await db.select({ id: messages.id }).from(messages).where(and(eq(messages.sessionId, sessionId), inArray(messages.id, sent)))).map((it) => it.id) : []);
      const known = new Set(sent);
      return [
        // One whose message was taken back is a note again.
        ...rows.map((it) => ({ id: it.id, place: it.place, body: it.body, messageId: it.messageId && there.has(it.messageId) ? it.messageId : null, resolved: it.resolvedAt !== null, createdAt: it.createdAt.toISOString() })),
        ...said.filter((it) => !known.has(it.id)).map((it) => ({ id: it.id, place: { kind: "line" as const, ...it.about! }, body: it.body, messageId: it.id, resolved: false, createdAt: it.at.toISOString() })),
      ].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },

    async add(ownerSub: string, sessionId: string, note: NewNote): Promise<Comment | null> {
      if (!(await mine(ownerSub, sessionId))) return null;
      const [row] = await db.insert(comments).values({ sessionId, ...note }).returning();
      return { id: row!.id, ...note, messageId: null, resolved: false, createdAt: row!.createdAt.toISOString() };
    },

    /** Null when it isn't there. `sent`: its words are in the chat, so they can't change here. */
    async change(ownerSub: string, sessionId: string, id: string, { body, resolved }: CommentChange): Promise<Comment | null | "sent"> {
      const was = (await store.list(ownerSub, sessionId))?.find((it) => it.id === id);
      if (!was) return null;
      if (body !== undefined && was.messageId) return "sent";
      const next = { ...was, body: body ?? was.body, resolved: resolved ?? was.resolved };
      const set = { body: next.body, messageId: next.messageId, resolvedAt: next.resolved ? sql`coalesce(${comments.resolvedAt}, now())` : null };
      // A message that was never a note gets its row here.
      await db
        .insert(comments)
        .values({ id, sessionId, place: next.place, body: next.body, messageId: next.messageId, resolvedAt: next.resolved ? new Date() : null, createdAt: new Date(next.createdAt) })
        .onConflictDoUpdate({ target: comments.id, set, setWhere: eq(comments.sessionId, sessionId) });
      return next;
    },

    /** Only a note: what was sent stays in the chat. */
    async remove(ownerSub: string, sessionId: string, id: string): Promise<boolean | "sent"> {
      const was = (await store.list(ownerSub, sessionId))?.find((it) => it.id === id);
      if (!was) return false;
      if (was.messageId) return "sent";
      await db.delete(comments).where(one(sessionId, id));
      return true;
    },

    /** These notes went out in this message. */
    async sent(sessionId: string, ids: readonly string[], messageId: string): Promise<void> {
      if (ids.length) await db.update(comments).set({ messageId }).where(and(eq(comments.sessionId, sessionId), inArray(comments.id, [...ids])));
    },
  };
  return store;
}
export type CommentStore = ReturnType<typeof createCommentStore>;

const Id = z.string().uuid();
const notFound = (c: Context) => c.json<ApiError>({ error: { code: "not_found", message: "That comment isn't here." } }, 404);
const invalid = (c: Context) => c.json<ApiError>({ error: { code: "invalid_request", message: "A comment needs words, and the line it's on." } }, 400);
const sentAlready = (c: Context) => c.json<ApiError>({ error: { code: "conflict", message: "It was already sent, so it stays in the chat." } }, 409);
const readBody = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined);

/** `/sessions/:id/comments`. A note becomes a message through `POST /sessions/:id/messages`. */
export function commentRoutes(store: CommentStore) {
  const app = new Hono<{ Variables: AccessVariables }>();
  const ids = (c: Context) => z.object({ id: Id, comment: Id }).safeParse(c.req.param()).data;

  app.get("/sessions/:id/comments", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const comments = id.success ? await store.list(c.get("identity").sub, id.data) : null;
    return comments ? c.json({ comments }) : notFound(c);
  });
  app.post("/sessions/:id/comments", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const body = NewNote.safeParse(await readBody(c));
    if (!body.success) return invalid(c);
    const comment = await store.add(c.get("identity").sub, id.data, body.data);
    return comment ? c.json({ comment }, 201) : notFound(c);
  });
  app.patch("/sessions/:id/comments/:comment", async (c) => {
    const at = ids(c);
    if (!at) return notFound(c);
    const body = CommentChange.safeParse(await readBody(c));
    if (!body.success) return invalid(c);
    const comment = await store.change(c.get("identity").sub, at.id, at.comment, body.data);
    return comment === "sent" ? sentAlready(c) : comment ? c.json({ comment }) : notFound(c);
  });
  app.delete("/sessions/:id/comments/:comment", async (c) => {
    const at = ids(c);
    const gone = at ? await store.remove(c.get("identity").sub, at.id, at.comment) : false;
    return gone === "sent" ? sentAlready(c) : gone ? c.body(null, 204) : notFound(c);
  });
  return app;
}
