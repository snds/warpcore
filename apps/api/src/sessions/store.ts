import { and, asc, desc, eq, gt, gte, inArray, lt, isNotNull, isNull, or, sql } from "drizzle-orm";
import { searchWords, type CreateSessionRequest, type Message, type SearchResult, type Session, type ToolCall, type UpdateSessionRequest } from "@warpcore/contracts";
import type { Db } from "../db/client";
import { messages, searchVector, sessions, tasks } from "../db/schema";
import { createProjectStore } from "../projects/store";

/** What the server records for a turn. Only the server fills in model, routing, tokens and cost. */
export type NewMessage = {
  role: Message["role"];
  content: string;
  status?: Message["status"];
  toolCalls?: ToolCall[] | null;
  toolCallId?: string | null;
  alias?: string | null;
  model?: string | null;
  routing?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  costUsd?: string | null;
};

const toSession = (row: typeof sessions.$inferSelect): Session => ({
  id: row.id,
  title: row.title,
  projectTag: row.projectTag,
  projectId: row.projectId,
  kind: row.kind,
  partition: row.partition,
  lastSeq: row.lastSeq,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  pinnedAt: row.pinnedAt?.toISOString() ?? null,
  archivedAt: row.archivedAt?.toISOString() ?? null,
  replyState: null,
  needsYou: false,
});

const toMessage = (row: typeof messages.$inferSelect): Message => ({
  id: row.id,
  sessionId: row.sessionId,
  seq: row.seq,
  role: row.role,
  content: row.content,
  status: row.status,
  toolCalls: row.toolCalls,
  toolCallId: row.toolCallId,
  alias: row.alias,
  model: row.model,
  routing: row.routing,
  inputTokens: row.inputTokens,
  outputTokens: row.outputTokens,
  costUsd: row.costUsd,
  createdAt: row.createdAt.toISOString(),
});

export const SESSION_PAGE = 100;
export const MESSAGE_PAGE = 200;
export const SEARCH_PAGE = 30;
const SNIPPET_BEFORE = 40;
const SNIPPET_AFTER = 100;

/** The part of a message around the first word that matched. */
export function snippetFor(content: string, words: string[]): string {
  const lower = content.toLowerCase();
  const found = words.map((w) => lower.indexOf(w)).filter((i) => i >= 0);
  const at = found.length ? Math.min(...found) : 0;
  const start = Math.max(0, at - SNIPPET_BEFORE);
  const end = at + SNIPPET_AFTER;
  return `${start > 0 ? "…" : ""}${content.slice(start, end).replace(/\s+/g, " ").trim()}${end < content.length ? "…" : ""}`;
}

/**
 * Sessions and messages, always through their owner. Someone else's session looks exactly like one
 * that doesn't exist: every call that takes a session id returns null for both.
 */
export function createSessionStore(db: Db) {
  const owned = (ownerSub: string, id: string) => and(eq(sessions.id, id), eq(sessions.ownerSub, ownerSub));
  const projectStore = createProjectStore(db);

  return {
    /**
     * Most recently active first, archived ones apart. `failed` here means the newest turn went
     * unanswered or was cut off; only the replies in progress know if one is still coming.
     */
    async list(ownerSub: string, opts: { archived?: boolean } = {}): Promise<Session[]> {
      const rows = await db
        .select({
          session: sessions,
          role: messages.role,
          status: messages.status,
          needsYou: sql<boolean>`exists (select 1 from ${tasks} where ${tasks.sessionId} = ${sessions.id} and ${tasks.state} = 'needs_you')`,
        })
        .from(sessions)
        .leftJoin(messages, and(eq(messages.sessionId, sessions.id), eq(messages.seq, sessions.lastSeq)))
        .where(and(eq(sessions.ownerSub, ownerSub), opts.archived ? isNotNull(sessions.archivedAt) : isNull(sessions.archivedAt)))
        .orderBy(desc(sessions.updatedAt), desc(sessions.id))
        .limit(SESSION_PAGE);
      return rows.map(({ session, role, status, needsYou }) => ({ ...toSession(session), replyState: role === "user" || status === "interrupted" ? "failed" : null, needsYou: Boolean(needsYou) }));
    },

    /** Conversations with these words in their title or a message, newest first, archived ones included. */
    async search(ownerSub: string, text: string): Promise<SearchResult[]> {
      const words = searchWords(text);
      if (words.length === 0) return [];
      // Only letters and numbers get this far. Every word matches as a prefix, for someone still typing.
      const query = sql`to_tsquery('simple', ${words.map((w) => `'${w}':*`).join(" & ")})`;
      const hits = db
        .selectDistinctOn([messages.sessionId], { sessionId: messages.sessionId, content: messages.content })
        .from(messages)
        .where(and(inArray(messages.role, ["user", "assistant"]), sql`${searchVector(messages.content)} @@ ${query}`))
        .orderBy(messages.sessionId, desc(messages.seq))
        .as("hits");
      const rows = await db
        .select({ session: sessions, content: hits.content })
        .from(sessions)
        .leftJoin(hits, eq(hits.sessionId, sessions.id))
        .where(and(eq(sessions.ownerSub, ownerSub), or(isNotNull(hits.sessionId), sql`${searchVector(sessions.title)} @@ ${query}`)))
        .orderBy(desc(sessions.updatedAt), desc(sessions.id))
        .limit(SEARCH_PAGE);
      return rows.map(({ session, content }) => ({ session: toSession(session), snippet: content === null ? null : snippetFor(content, words) }));
    },

    /** Leaves `updatedAt` alone: this isn't anything new being said. */
    async update(ownerSub: string, id: string, change: UpdateSessionRequest): Promise<Session | null> {
      // A chat's project follows its tag (T1.1, A4): naming one finds or makes it, clearing it leaves the chat in none.
      const project = change.projectTag ? await projectStore.ensure(ownerSub, change.projectTag) : null;
      const [row] = await db
        .update(sessions)
        .set({
          ...(change.title !== undefined && { title: change.title }),
          ...(change.projectTag !== undefined && { projectTag: project?.name ?? null, projectId: project?.id ?? null }),
          ...(change.pinned !== undefined && { pinnedAt: change.pinned ? sql`now()` : null }),
          ...(change.archived !== undefined && { archivedAt: change.archived ? sql`now()` : null }),
        })
        .where(owned(ownerSub, id))
        .returning();
      return row ? toSession(row) : null;
    },

    /** Gone for good, with its messages. */
    async remove(ownerSub: string, id: string): Promise<boolean> {
      const rows = await db.delete(sessions).where(owned(ownerSub, id)).returning({ id: sessions.id });
      return rows.length > 0;
    },

    async create(ownerSub: string, input: CreateSessionRequest): Promise<Session> {
      const project = input.projectTag ? await projectStore.ensure(ownerSub, input.projectTag) : null;
      const [row] = await db
        .insert(sessions)
        .values({ ownerSub, title: input.title ?? null, projectTag: project?.name ?? null, projectId: project?.id ?? null, partition: input.partition })
        .returning();
      return toSession(row!);
    },

    async get(ownerSub: string, id: string): Promise<Session | null> {
      const [row] = await db.select().from(sessions).where(owned(ownerSub, id));
      return row ? toSession(row) : null;
    },

    /** The session's messages after `after`, oldest first; `null` if it isn't the owner's. */
    async messages(ownerSub: string, sessionId: string, opts: { after?: number; before?: number; limit?: number } = {}): Promise<Message[] | null> {
      if (!(await this.get(ownerSub, sessionId))) return null;
      if (opts.before !== undefined) {
        const older = await db
          .select()
          .from(messages)
          .where(and(eq(messages.sessionId, sessionId), lt(messages.seq, opts.before), gt(messages.seq, opts.after ?? 0)))
          .orderBy(desc(messages.seq))
          .limit(opts.limit ?? MESSAGE_PAGE);
        return older.reverse().map(toMessage);
      }
      const rows = await db
        .select()
        .from(messages)
        .where(and(eq(messages.sessionId, sessionId), gt(messages.seq, opts.after ?? 0)))
        .orderBy(asc(messages.seq))
        .limit(opts.limit ?? MESSAGE_PAGE);
      return rows.map(toMessage);
    },

    /**
     * Takes back the newest person's message and everything after it, its reply included, so it can be
     * edited and sent again. `seq` keeps counting up, so no device mistakes a new message for one it saw.
     * Returns what was taken back, or `null` if the session isn't the owner's or has nothing to take.
     */
    async removeLastTurn(ownerSub: string, sessionId: string): Promise<Message | null> {
      return db.transaction(async (tx) => {
        // Locks the session's row, so a message can't be added halfway through.
        const [session] = await tx.update(sessions).set({ updatedAt: sql`now()` }).where(owned(ownerSub, sessionId)).returning({ id: sessions.id });
        if (!session) return null;
        const [last] = await tx
          .select()
          .from(messages)
          .where(and(eq(messages.sessionId, sessionId), eq(messages.role, "user")))
          .orderBy(desc(messages.seq))
          .limit(1);
        if (!last) return null;
        await tx.delete(messages).where(and(eq(messages.sessionId, sessionId), gte(messages.seq, last.seq)));
        return toMessage(last);
      });
    },

    /**
     * Adds a turn. Incrementing `last_seq` locks the session's row until the insert commits, so two
     * devices writing at once get consecutive numbers rather than a collision.
     */
    async append(ownerSub: string, sessionId: string, message: NewMessage): Promise<Message | null> {
      return db.transaction(async (tx) => {
        const [session] = await tx
          .update(sessions)
          // Writing in an archived conversation brings it back.
          .set({ lastSeq: sql`${sessions.lastSeq} + 1`, updatedAt: sql`now()`, ...(message.role === "user" && { archivedAt: null }) })
          .where(owned(ownerSub, sessionId))
          .returning({ seq: sessions.lastSeq });
        if (!session) return null;
        const [row] = await tx
          .insert(messages)
          .values({ ...message, sessionId, seq: session.seq })
          .returning();
        return toMessage(row!);
      });
    },
  };
}

export type SessionStore = ReturnType<typeof createSessionStore>;
