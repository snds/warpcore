import { and, asc, desc, eq, gt, lte, ne, sql } from "drizzle-orm";
import { withUsed } from "@warpcore/contracts/chat-integration";
import type { ChatHead, ChatMessage, PutChatRequest } from "@warpcore/contracts/sync";
import type { Db } from "../db/client";
import { docs, messages, messageSummaries, projects, sessions, tasks } from "../db/schema";

/** One answer's worth of messages. nginx takes a request of 10 MB on this path; one long message can pass this alone. */
const PIECE_CHARS = 2_000_000;
const PIECE_ROWS = 500;

const headOf = (row: typeof sessions.$inferSelect): ChatHead => ({
  id: row.id,
  title: row.title,
  namedBy: row.namedBy,
  kind: row.kind,
  projectId: row.projectId,
  partition: row.partition,
  lastSeq: row.lastSeq,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  pinned: row.pinnedAt !== null,
  archived: row.archivedAt !== null,
  imported: row.importSource ? { source: row.importSource, sourceId: row.importSourceId, url: row.importUrl, brief: row.importBrief } : null,
  integrations: row.integrations,
});
const messageOf = ({ sessionId: _, createdAt, ...row }: typeof messages.$inferSelect): ChatMessage => ({ ...row, createdAt: createdAt.toISOString() });

/** Chats as whole copies, for a device that keeps the same ones. Always through their owner, like the session store. */
export function createChatCopies(db: Db) {
  const owned = (sub: string, id: string) => and(eq(sessions.id, id), eq(sessions.ownerSub, sub));
  const has = async (sub: string, id: string) => (await db.select({ id: sessions.id }).from(sessions).where(owned(sub, id))).length > 0;

  return {
    /** The latest first: a long first time brings what the person is most likely to want soonest. */
    heads: async (sub: string): Promise<ChatHead[]> => (await db.select().from(sessions).where(eq(sessions.ownerSub, sub)).orderBy(desc(sessions.updatedAt))).map(headOf),

    marks: async (sub: string, id: string): Promise<{ id: string; seq: number }[] | null> =>
      (await has(sub, id)) ? db.select({ id: messages.id, seq: messages.seq }).from(messages).where(eq(messages.sessionId, id)).orderBy(asc(messages.seq)) : null,

    messages: async (sub: string, id: string, after: number): Promise<{ messages: ChatMessage[]; more: boolean } | null> => {
      if (!(await has(sub, id))) return null;
      const rows = await db.select().from(messages).where(and(eq(messages.sessionId, id), gt(messages.seq, after))).orderBy(asc(messages.seq)).limit(PIECE_ROWS + 1);
      let size = 0;
      const cut = rows.findIndex((row, i) => i === PIECE_ROWS || ((size += row.content.length + JSON.stringify([row.sources, row.toolCalls]).length) > PIECE_CHARS && i > 0));
      return { messages: (cut < 0 ? rows : rows.slice(0, cut)).map(messageOf), more: cut >= 0 };
    },

    /** False: it changed since the sender looked, or an id is someone else's. Nothing is written then. */
    put: async (sub: string, { chat, after, messages: given, more, expect }: PutChatRequest): Promise<boolean> =>
      db
        .transaction(async (tx) => {
          const [now] = await tx.select().from(sessions).where(eq(sessions.id, chat.id)).for("update");
          if (now ? now.ownerSub !== sub || now.updatedAt.toISOString() !== expect : expect !== null) return false;
          const [project] = chat.projectId ? await tx.select().from(projects).where(and(eq(projects.id, chat.projectId), eq(projects.ownerSub, sub))) : [];
          if (chat.projectId && (!project || project.partition !== chat.partition)) return false;
          if (now && now.partition !== chat.partition) return false;

          let kind = now?.kind ?? chat.kind;
          if (!now && kind === "project_chat") {
            // A project has one chat of its own. An empty one makes room; one with words in it stays, and this comes beside it.
            const mine = and(eq(sessions.ownerSub, sub), eq(sessions.projectId, project?.id ?? chat.id), eq(sessions.kind, "project_chat"));
            await tx.delete(sessions).where(
              and(mine, sql`not exists (select 1 from ${messages} where ${messages.sessionId} = ${sessions.id})`, sql`not exists (select 1 from ${docs} where ${docs.sessionId} = ${sessions.id})`, sql`not exists (select 1 from ${tasks} where ${tasks.sessionId} = ${sessions.id})`),
            );
            if (!project || (await tx.select({ id: sessions.id }).from(sessions).where(mine)).length > 0) kind = "conversation";
          }
          const at = new Date();
          const said = {
            title: chat.title,
            namedBy: chat.namedBy,
            projectId: project?.id ?? null,
            projectTag: project && !project.unsorted ? project.name : null,
            pinnedAt: chat.pinned ? (now?.pinnedAt ?? at) : null,
            archivedAt: chat.archived ? (now?.archivedAt ?? at) : null,
            // Joined, never replaced: a side that hasn't heard of a limit can't lift it.
            ...(chat.integrations && { integrations: withUsed(now?.integrations ?? [], chat.integrations) }),
            // Before the last piece it keeps its old time, so a copy cut off half way is seen as behind and sent again.
            ...(more ? {} : { lastSeq: chat.lastSeq, updatedAt: new Date(chat.updatedAt) }),
          };
          if (now) await tx.update(sessions).set(said).where(eq(sessions.id, chat.id));
          else {
            const from = chat.imported;
            await tx.insert(sessions).values({
              id: chat.id,
              ownerSub: sub,
              kind,
              partition: chat.partition,
              createdAt: new Date(chat.createdAt),
              updatedAt: new Date(chat.createdAt),
              ...said,
              ...(from ? { importSource: from.source, importSourceId: from.sourceId, importUrl: from.url, importBrief: from.brief } : {}),
            });
          }
          await tx.delete(messages).where(and(eq(messages.sessionId, chat.id), gt(messages.seq, after)));
          await tx.delete(messageSummaries).where(and(eq(messageSummaries.sessionId, chat.id), gt(messageSummaries.throughSeq, after)));
          if (given.length > 0) {
            // A quote's link holds only to a message that's here. The quoted words stay either way.
            const here = new Set([...(await tx.select({ id: messages.id }).from(messages).where(and(eq(messages.sessionId, chat.id), lte(messages.seq, after)))), ...given].map((it) => it.id));
            await tx.insert(messages).values(given.map((it) => ({ ...it, sessionId: chat.id, replyToId: it.replyToId && here.has(it.replyToId) ? it.replyToId : null, createdAt: new Date(it.createdAt) })));
          }
          return true;
        })
        // An id already in use by another chat.
        .catch((err: unknown) => {
          const code = (err as { code?: string; cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code;
          if (code === "23505") return false;
          throw err;
        }),

    /** The project's own chat becomes a chat in it, to let the server's take that place. */
    stepAside: async (sub: string, projectId: string, except: string, title: string): Promise<void> => {
      await db
        .update(sessions)
        .set({ kind: "conversation", title })
        .where(and(eq(sessions.ownerSub, sub), eq(sessions.projectId, projectId), eq(sessions.kind, "project_chat"), ne(sessions.id, except), gt(sessions.lastSeq, 0)));
    },
  };
}
export type ChatCopies = ReturnType<typeof createChatCopies>;
