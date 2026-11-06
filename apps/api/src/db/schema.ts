import { sql, type SQL } from "drizzle-orm";
import { index, integer, jsonb, numeric, pgEnum, pgTable, text, timestamp, unique, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import type { ToolCall } from "@warpcore/contracts";

export const partition = pgEnum("partition", ["personal", "work"]);
export const messageRole = pgEnum("message_role", ["system", "user", "assistant", "tool"]);
export const messageStatus = pgEnum("message_status", ["complete", "interrupted", "cancelled"]);

/**
 * Text as search sees it. Punctuation becomes spaces, so `tsx` finds `shell.tsx`, which Postgres's own
 * parser would keep as one token. `left` because a tsvector refuses text past about 1 MB.
 */
export const searchVector = (column: AnyPgColumn): SQL =>
  sql`to_tsvector('simple', regexp_replace(left(${column}, 100000), '[[:punct:][:space:]]+', ' ', 'g'))`;

/** A conversation. Its canvas joins it in W2. */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Access's subject id for the viewer who owns it. Every query filters on this. */
    ownerSub: text("owner_sub").notNull(),
    title: text("title"),
    projectTag: text("project_tag"),
    partition: partition("partition").notNull().default("personal"),
    /** The newest message's `seq`. Incrementing it is what orders a session's messages. */
    lastSeq: integer("last_seq").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** When something new was said. Renaming, pinning and archiving leave it alone, so they don't reorder the list. */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    pinnedAt: timestamp("pinned_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [index("sessions_owner_updated").on(t.ownerSub, t.updatedAt.desc())],
);

/** One turn, including tool calls and their results. */
export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    /** 1, 2, 3… within the session. A device that was away asks for what came after the last it saw. */
    seq: integer("seq").notNull(),
    role: messageRole("role").notNull(),
    content: text("content").notNull(),
    /** A partial reply is kept for the reader, and left out of what later replies are given. */
    status: messageStatus("status").notNull().default("complete"),
    toolCalls: jsonb("tool_calls").$type<ToolCall[]>(),
    toolCallId: text("tool_call_id"),
    /** The task alias asked for, such as `code-deep`. */
    alias: text("alias"),
    /** The physical model that answered. */
    model: text("model"),
    /** How the gateway routed it: `primary` or `fallback`. */
    routing: text("routing"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("messages_session_seq").on(t.sessionId, t.seq), index("messages_search").using("gin", searchVector(t.content))],
);
