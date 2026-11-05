import { and, asc, desc, eq, gt, sql } from "drizzle-orm";
import type { CreateSessionRequest, Message, Session, ToolCall } from "@warpcore/contracts";
import type { Db } from "../db/client";
import { messages, sessions } from "../db/schema";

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
  partition: row.partition,
  lastSeq: row.lastSeq,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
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

/**
 * Sessions and messages, always through their owner. Someone else's session looks exactly like one
 * that doesn't exist: every call that takes a session id returns null for both.
 */
export function createSessionStore(db: Db) {
  const owned = (ownerSub: string, id: string) => and(eq(sessions.id, id), eq(sessions.ownerSub, ownerSub));

  return {
    /** Most recently active first. */
    async list(ownerSub: string): Promise<Session[]> {
      const rows = await db
        .select()
        .from(sessions)
        .where(eq(sessions.ownerSub, ownerSub))
        .orderBy(desc(sessions.updatedAt), desc(sessions.id))
        .limit(SESSION_PAGE);
      return rows.map(toSession);
    },

    async create(ownerSub: string, input: CreateSessionRequest): Promise<Session> {
      const [row] = await db
        .insert(sessions)
        .values({ ownerSub, title: input.title ?? null, projectTag: input.projectTag ?? null, partition: input.partition })
        .returning();
      return toSession(row!);
    },

    async get(ownerSub: string, id: string): Promise<Session | null> {
      const [row] = await db.select().from(sessions).where(owned(ownerSub, id));
      return row ? toSession(row) : null;
    },

    /** The session's messages after `after`, oldest first; `null` if it isn't the owner's. */
    async messages(ownerSub: string, sessionId: string, opts: { after?: number; limit?: number } = {}): Promise<Message[] | null> {
      if (!(await this.get(ownerSub, sessionId))) return null;
      const rows = await db
        .select()
        .from(messages)
        .where(and(eq(messages.sessionId, sessionId), gt(messages.seq, opts.after ?? 0)))
        .orderBy(asc(messages.seq))
        .limit(opts.limit ?? MESSAGE_PAGE);
      return rows.map(toMessage);
    },

    /**
     * Adds a turn. Incrementing `last_seq` locks the session's row until the insert commits, so two
     * devices writing at once get consecutive numbers rather than a collision.
     */
    async append(ownerSub: string, sessionId: string, message: NewMessage): Promise<Message | null> {
      return db.transaction(async (tx) => {
        const [session] = await tx
          .update(sessions)
          .set({ lastSeq: sql`${sessions.lastSeq} + 1`, updatedAt: sql`now()` })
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
