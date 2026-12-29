import { ChatIntegration } from "./chat-integration";
import { z } from "zod";
import { Answered, MessageSource, LineNote, Partition, SessionKind, ThreadLink, ToolCall } from "./index";

/** How the desktop app and the person's server keep the same chats. Kept apart so the web app never downloads it. */

const noNul = (v: string) => !v.includes("\u0000");
const When = z.string().datetime();
const App = z.enum(["claude", "claude-code", "codex"]);

/** A chat as the other side needs to know it, without its messages. `updatedAt` moves only when something is said or taken back. */
export const ChatHead = z.object({
  id: z.string().uuid(),
  title: z.string().max(1_000).refine(noNul).nullable(),
  namedBy: z.enum(["person", "auto"]).nullable(),
  kind: SessionKind,
  /** A project of the side that says it. */
  projectId: z.string().uuid().nullable(),
  partition: Partition,
  lastSeq: z.number().int().nonnegative(),
  createdAt: When,
  updatedAt: When,
  pinned: z.boolean(),
  archived: z.boolean(),
  imported: z.object({ source: App, sourceId: z.string().max(200).nullable(), url: z.string().max(2_000).nullable(), brief: z.string().refine(noNul).nullable() }).nullable(),
  /** What it used, so a chat with limits has them on both sides. One side may be older than this. */
  integrations: z.array(ChatIntegration).max(200).nullish(),
});
export type ChatHead = z.infer<typeof ChatHead>;

/** A message with everything both sides keep of it. */
export const ChatMessage = z.object({
  id: z.string().uuid(),
  seq: z.number().int().positive(),
  role: z.enum(["system", "user", "assistant", "tool"]),
  content: z.string().refine(noNul),
  status: z.enum(["complete", "interrupted", "cancelled"]),
  toolCalls: z.array(ToolCall).nullable(),
  toolCallId: z.string().nullable(),
  alias: z.string().nullable(),
  model: z.string().nullable(),
  routing: z.string().nullable(),
  inputTokens: z.number().int().nonnegative().nullable(),
  outputTokens: z.number().int().nonnegative().nullable(),
  costUsd: z.string().regex(/^\d+(\.\d+)?$/).nullable(),
  sources: z.array(MessageSource).nullable(),
  replyToId: z.string().uuid().nullable(),
  replyExcerpt: z.string().nullable(),
  suggestions: z.array(z.string()).nullable(),
  // One side may be older than this.
  about: LineNote.nullable().default(null),
  threads: z.array(ThreadLink).nullable().default(null),
  answered: Answered.nullable().default(null),
  importedFrom: App.nullable(),
  createdAt: When,
});
export type ChatMessage = z.infer<typeof ChatMessage>;

/** GET /api/sync/chats: every chat, with none left out, so one that's missing was deleted. `busy`: a reply is being written. */
export const ChatHeadsResponse = z.object({ chats: z.array(ChatHead.extend({ busy: z.boolean() })) });
export type ChatHeadsResponse = z.infer<typeof ChatHeadsResponse>;

/** GET /api/sync/chats/:id/marks: which message is where, to find how far two sides agree. */
export const ChatMarksResponse = z.object({ marks: z.array(z.object({ id: z.string().uuid(), seq: z.number().int().positive() })) });

/** GET /api/sync/chats/:id/messages?after=: the next ones, up to about 2 MB. `more`: ask again after the last. */
export const ChatMessagesResponse = z.object({ messages: z.array(ChatMessage), more: z.boolean() });

/**
 * PUT /api/sync/chats/:id: this chat, with these messages in place of all it has after `after`. A long one comes in
 * pieces, and only the last (`more` false) counts as said. `expect` is when the chat last changed as the sender saw
 * it, or null for one that's new there: anything else is a conflict, and nothing is written.
 */
export const PutChatRequest = z
  .object({ chat: ChatHead, after: z.number().int().nonnegative(), messages: z.array(ChatMessage).max(2_000), more: z.boolean(), expect: When.nullable() })
  .strict()
  .refine((v) => v.messages.every((it, i) => it.seq > (v.messages[i - 1]?.seq ?? v.after) && it.seq <= v.chat.lastSeq), "messages go in order");
export type PutChatRequest = z.infer<typeof PutChatRequest>;
