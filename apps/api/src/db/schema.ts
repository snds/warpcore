import type { IntegrationTalk } from "../integrations/in-chat";
import type { StoredContext } from "../workspace/context";
import { sql, type SQL } from "drizzle-orm";
import { bigint, boolean, customType, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, smallint, text, timestamp, unique, uniqueIndex, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import type { Budgets } from "@warpcore/contracts/budgets";
import type { AskEachOther, FactoryRunState, FactoryState, FactoryStepState, GoalPartState, GoalState, ProjectAskState } from "@warpcore/contracts/project-asks";
import type { CommentPlace } from "@warpcore/contracts/session-requests";
import type { Answered, ExpertReview, ChatIntegration, MessageSource, LineNote, Session, TaskRepo, ThreadLink, Schedule, TaskAutonomy, TaskPolicy, ToolCall } from "@warpcore/contracts";
import type { AddedTool } from "@warpcore/contracts/chat-integration";
import type { AbilityRules, AccountKind, AccountUse, AppAbility } from "@warpcore/contracts/connected-apps";
import type { NotificationAction, NotificationKind, NotificationTone } from "@warpcore/contracts/notifications";

export const partition = pgEnum("partition", ["personal", "work"]);
export const messageRole = pgEnum("message_role", ["system", "user", "assistant", "tool"]);
export const messageStatus = pgEnum("message_status", ["complete", "interrupted", "cancelled"]);

/**
 * Text as search sees it. Punctuation becomes spaces, so `tsx` finds `shell.tsx`, which Postgres's own
 * parser would keep as one token. `left` because a tsvector refuses text past about 1 MB.
 */
export const searchVector = (column: AnyPgColumn): SQL =>
  sql`to_tsvector('simple', regexp_replace(left(${column}, 100000), '[[:punct:][:space:]]+', ' ', 'g'))`;

/**
 * A project: the root of a person's work (D17). Tasks belong to one; conversations may. `folder` is a name, not
 * a path: each computer resolves it to `<home>/Projects/<folder>` (T1.1, A1). One project per person is
 * `unsorted`, for tasks started in a chat that's in no project (A3).
 */
export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    name: text("name").notNull(),
    folder: text("folder").notNull(),
    /** Synapse's stable project-home id, once it has them (Synapse L8.4). */
    homeId: text("home_id"),
    partition: partition("partition").notNull().default("personal"),
    unsorted: boolean("unsorted").notNull().default(false),
    /** The person's mark for it (TH.3): a Unicron icon name and a swatch, 1 to 12. Null shows the defaults. */
    icon: text("icon"),
    swatch: smallint("swatch"),
    /** Pinned to the top of the sidebar (TH.3). One owner, so it lives on the project (A1). */
    pinnedAt: timestamp("pinned_at", { withTimezone: true }),
    /** Marked unread by the person (TH.3); opening the project clears it. */
    unreadAt: timestamp("unread_at", { withTimezone: true }),
    /** Where it stands, once the person says. Null: its workspace README's word, or active. */
    status: text("status").$type<"active" | "planning" | "paused">(),
    /** The person's instructions for it (Project Settings): every chat in the project reads them first. Empty: none. */
    instructions: text("instructions").notNull().default(""),
    /** Its repos (Project Settings, Repos and folders), and the one new tasks here start in when they name none. */
    repos: jsonb("repos").$type<{ remote: string; baseRef: string }[]>().notNull().default([]),
    defaultRepo: text("default_repo"),
    /** Skills the person gave it, by name. */
    skills: jsonb("skills").$type<string[]>().notNull().default([]),
    /** Its new tasks are filed in Linear when the server mirrors (Project Settings, Connectors). */
    linear: boolean("linear").notNull().default(true),
    /** What it tells the person about, as a toast (Project Settings, Notifications). */
    notify: text("notify").$type<"needs_you" | "needs_you_and_done" | "nothing">().notNull().default("needs_you"),
    /**
     * Where its context lives (import canvas, decisions 4 and 19): Warpcore's default folder on the server, a
     * workspace folder (relative to the workspace, so each computer finds it in its own copy), or a folder on a
     * paired computer. `contextConfirmedAt`: the person answered the "use this folder?" ask, so it isn't asked again.
     */
    contextKind: text("context_kind").$type<"default" | "workspace" | "folder">().notNull().default("default"),
    contextPath: text("context_path"),
    contextConfirmedAt: timestamp("context_confirmed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [
    unique("projects_owner_name").on(t.ownerSub, t.name),
    unique("projects_owner_folder").on(t.ownerSub, t.folder),
    uniqueIndex("projects_owner_unsorted").on(t.ownerSub).where(sql`${t.unsorted}`),
  ],
);

export const projectLinkKind = pgEnum("project_link_kind", ["uses", "feeds", "shares_repo", "related"]);

/** Another project this one works with (T7 fills it). Both ends belong to the same person. */
export const projectLinks = pgTable(
  "project_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    fromProjectId: uuid("from_project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    toProjectId: uuid("to_project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    kind: projectLinkKind("kind").notNull(),
    /** Whether the two may ask each other. Kept the same on both directions. */
    asks: text("asks").$type<AskEachOther>().notNull().default("ask"),
    /** Chats in the first project may read the second one's notes. One direction only. */
    reads: boolean("reads").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("project_links_pair").on(t.fromProjectId, t.toProjectId, t.kind)],
);

/** What a conversation is: one on its own or in a project, or a project's own chat (T1.1, A5). */
export const sessionKind = pgEnum("session_kind", ["conversation", "project_chat"]);

/** Who gave a conversation its title (E.1): a person's name always wins, so Warpcore only names one it named. */
export const sessionNamedBy = pgEnum("session_named_by", ["person", "auto"]);

/** A conversation. Its canvas joins it in W2. */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Access's subject id for the viewer who owns it. Every query filters on this. */
    ownerSub: text("owner_sub").notNull(),
    title: text("title"),
    /** The project's name, kept in step with `projectId` until the web app reads projects (T1.1, A4). */
    projectTag: text("project_tag"),
    kind: sessionKind("kind").notNull().default("conversation"),
    /** Null until it has a title. `person` once someone named it: Warpcore never renames it after that. */
    namedBy: sessionNamedBy("named_by"),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    partition: partition("partition").notNull().default("personal"),
    /** The newest message's `seq`. Incrementing it is what orders a session's messages. */
    lastSeq: integer("last_seq").notNull().default(0),
    /** pi-desktop's agent checklist: the plan the chat's model keeps, through its `update_checklist` tool. */
    checklist: jsonb("checklist").$type<{ text: string; done: boolean }[]>(),
    /** The integrations its replies have used, and any the person left out. */
    integrations: jsonb("integrations").$type<ChatIntegration[]>(),
    /** Tools and skills it has besides its project's: put there by the person, or found by its agent. */
    added: jsonb("added").$type<AddedTool[]>().notNull().default([]),
    /** What choosing them for its next request needs to know. Never sent to the app. */
    integrationTalk: jsonb("integration_talk").$type<IntegrationTalk>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** When something new was said. Renaming, pinning and archiving leave it alone, so they don't reorder the list. */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    pinnedAt: timestamp("pinned_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    /** T1.6: where it continued, once moved into a project's chat; archived with a link back. */
    movedToId: uuid("moved_to_id").references((): AnyPgColumn => sessions.id, { onDelete: "set null" }),
    /** The "Brought in" message the move left in the project's chat, which Undo takes back. */
    movedMessageId: uuid("moved_message_id"),
    movedAt: timestamp("moved_at", { withTimezone: true }),
    /** The budget picked for this chat. One that's gone since counts as none picked. */
    budgetId: uuid("budget_id"),
    /** The expert in charge (contracts, experts.ts): picked by the project's chat, or by the person. */
    expert: text("expert"),
    /**
     * Brought in by an import (import canvas, decision 2): the source app, its id for the chat there, and where it
     * opens. It's a chat like any other here and can be resumed; the source's copy is never changed.
     */
    importSource: text("import_source").$type<"claude" | "claude-code" | "codex">(),
    importSourceId: text("import_source_id"),
    importUrl: text("import_url"),
    /** Its resume brief (decision 20): where it stands, decided, open, files. Replies here read it first, as quoted data. */
    importBrief: text("import_brief"),
    /** The repo and branch its messages are about. Both or neither. */
    repoRemote: text("repo_remote"),
    repoBaseRef: text("repo_base_ref"),
  },
  (t) => [index("sessions_owner_updated").on(t.ownerSub, t.updatedAt.desc()), index("sessions_project").on(t.projectId)],
);

export const suggestionOutcome = pgEnum("suggestion_outcome", ["offered", "kept", "moved"]);

/**
 * T1.6 (B.3): which projects a conversation was offered, and what the person did. Once per project: a project
 * they kept it out of comes back only on a much stronger signal.
 */
export const sessionSuggestions = pgTable(
  "session_suggestions",
  {
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    ownerSub: text("owner_sub").notNull(),
    outcome: suggestionOutcome("outcome").notNull().default("offered"),
    score: numeric("score", { precision: 6, scale: 2 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.projectId] })],
);

/**
 * D13 (T1.7): a summary standing in for a stretch of a conversation in the prompt. Messages are never deleted or
 * changed; this is a new row saying which ones it covers (up to and including `throughSeq`).
 */
export const messageSummaries = pgTable(
  "message_summaries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    throughSeq: integer("through_seq").notNull(),
    content: text("content").notNull(),
    alias: text("alias").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("message_summaries_session").on(t.sessionId, t.throughSeq.desc())],
);

export const docKind = pgEnum("doc_kind", ["canvas", "note"]);

/** An app's ability, with what a model needs to use it. */
export type StoredTool = AppAbility & { description: string; parameters: Record<string, unknown> };

const bytes = customType<{ data: Uint8Array; driverData: Uint8Array }>({ dataType: () => "bytea" });

/** A canvas or a note. It belongs to a project (D17); the conversation it was made in is a link, kept while that exists. */
export const docs = pgTable(
  "docs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Access's subject id for its owner. Every query filters on this (T1.3: no longer through the chat). */
    ownerSub: text("owner_sub").notNull(),
    /** The project it belongs to (D17): its chat's when made, or the person's Unsorted one. */
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    /** The conversation it was made in, while that exists. Deleting the conversation keeps the doc (D17). */
    sessionId: uuid("session_id").references(() => sessions.id, { onDelete: "set null" }),
    kind: docKind("kind").notNull().default("canvas"),
    title: text("title").notNull(),
    /** The Yjs document, all of it. Null until someone's written something. */
    state: bytes("state"),
    /** What it says, for search, since `state` is binary. Follows `state`, and is never edited itself. */
    text: text("text"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("docs_session").on(t.sessionId, t.createdAt), index("docs_owner_updated").on(t.ownerSub, t.updatedAt.desc()), index("docs_project").on(t.projectId), index("docs_search").using("gin", searchVector(t.text))],
);

/**
 * What a doc said, saved now and then, for its Changes tab (SCR-doc, "See what changed"). Saves close together
 * fold into one: a row is a sitting's worth of editing, `savedAt` its last save. Text only, as search reads it.
 */
export const docVersions = pgTable(
  "doc_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    docId: uuid("doc_id")
      .notNull()
      .references(() => docs.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    /** When this sitting began. */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Its last save: the time the tab shows. */
    savedAt: timestamp("saved_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("doc_versions_doc").on(t.docId, t.savedAt.desc())],
);

/**
 * Where a viewer's tasks may download from. The key is sealed with SOURCES_KEY, bound to its row and owner, and
 * opened only to hand to the sandbox manager.
 */
export const downloadSources = pgTable(
  "download_sources",
  {
    id: uuid("id").primaryKey(),
    ownerSub: text("owner_sub").notNull(),
    name: text("name").notNull(),
    scheme: text("scheme").notNull(),
    host: text("host").notNull(),
    port: integer("port"),
    pathPrefix: text("path_prefix").notNull(),
    /** Project tags. Empty for every project. */
    projects: jsonb("projects").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    keyHeader: text("key_header"),
    keySealed: bytes("key_sealed"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("download_sources_owner").on(t.ownerSub, t.createdAt)],
);

/** One turn, including tool calls and their results. */
/**
 * pi-desktop's follow-up queue: what the person sent while a reply was being written, waiting its turn.
 * It runs in order when a reply ends well; Stop and failures leave it. `steer` puts one first, and a reply
 * between tool steps reads it at once.
 */
export const queuedMessages = pgTable(
  "queued_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    alias: text("alias").notNull(),
    steer: boolean("steer").notNull().default(false),
    replyToId: uuid("reply_to_id"),
    replyExcerpt: text("reply_excerpt"),
    /** Sent by a project's own chat, not typed by the person. */
    threads: jsonb("threads").$type<ThreadLink[]>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("queued_messages_session").on(t.sessionId, t.createdAt)],
);

/**
 * Landscape pick 6: a reply's words so far, written every couple of seconds while it streams. A finished reply
 * removes its row. One still here at start-up was cut off by a restart, and becomes an interrupted message the
 * person can Continue, so a restart loses at most the last couple of seconds of a reply instead of all of it.
 */
export const replyDrafts = pgTable("reply_drafts", {
  replyId: uuid("reply_id").primaryKey(),
  sessionId: uuid("session_id")
    .notNull()
    .references(() => sessions.id, { onDelete: "cascade" }),
  ownerSub: text("owner_sub").notNull(),
  alias: text("alias").notNull(),
  model: text("model"),
  routing: text("routing"),
  content: text("content").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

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
    /** T2.6: the notes the reply was given, as citations, so its chips open the lines it used. */
    sources: jsonb("sources").$type<MessageSource[]>(),
    /** Reply as a link: the message this one answers (null once that's taken back) and the words quoted from it. */
    replyToId: uuid("reply_to_id").references((): AnyPgColumn => messages.id, { onDelete: "set null" }),
    replyExcerpt: text("reply_excerpt"),
    /** The line of a change it's about. */
    about: jsonb("about").$type<LineNote>(),
    /** The question it answers. */
    answered: jsonb("answered").$type<Answered>(),
    /** The threads it started, or the chat it came from. */
    threads: jsonb("threads").$type<ThreadLink[]>(),
    /** Up to three short next messages the person might send, after a reply. */
    suggestions: jsonb("suggestions").$type<string[]>(),
    /** An imported message's source app: importing again counts these to bring only what's new. */
    importedFrom: text("imported_from").$type<"claude" | "claude-code" | "codex">(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("messages_session_seq").on(t.sessionId, t.seq), index("messages_search").using("gin", searchVector(t.content))],
);

/** What a person said on a place in what a chat makes. A message about a line is one too, with a row only once it's resolved. */
export const comments = pgTable(
  "comments",
  {
    /** For a message that was never a note, the message's own. */
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    place: jsonb("place").$type<CommentPlace>().notNull(),
    body: text("body").notNull(),
    /** The message that sent it. No reference: copying a chat between devices takes its messages out and puts them back. */
    messageId: uuid("message_id"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("comments_session").on(t.sessionId, t.createdAt)],
);

/** How an ask stands. `needs_you` isn't its end: it goes on once the person has answered. */
export type AskState = NonNullable<Session["ask"]>;

/**
 * Something one chat asked of another: a project's own chat, of a thread in that project. Kept apart from the messages
 * so what came of it is told once, even when the asking chat was busy or Warpcore restarted in between.
 */
export const asks = pgTable(
  "asks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    fromSessionId: uuid("from_session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    toSessionId: uuid("to_session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    state: text("state").$type<AskState>().notNull().default("working"),
    /** What another project asked that this is part of answering. */
    forAskId: uuid("for_ask_id"),
    /** What the thread said as it stopped, in its own words. */
    words: text("words"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** When the asking chat was told how it stands now. Null: not yet. */
    toldAt: timestamp("told_at", { withTimezone: true }),
  },
  (t) => [index("asks_from").on(t.fromSessionId, t.createdAt), index("asks_to").on(t.toSessionId)],
);

/** Something a chat asked of another project: written by a model, let through by the person, answered by that project's chat. */
export const projectAsks = pgTable(
  "project_asks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    fromProjectId: uuid("from_project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    fromSessionId: uuid("from_session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    toProjectId: uuid("to_project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    /** The other project's chat. Null until it's sent. */
    toSessionId: uuid("to_session_id").references(() => sessions.id, { onDelete: "set null" }),
    /** The ask this one helps answer. */
    parentId: uuid("parent_id"),
    words: text("words").notNull(),
    alias: text("alias").notNull(),
    state: text("state").$type<ProjectAskState>().notNull().default("draft"),
    answer: text("answer"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** When the person let it through themselves. Null: a standing yes did. */
    pressedAt: timestamp("pressed_at", { withTimezone: true }),
    /** When the asking chat was told how it ended. */
    toldAt: timestamp("told_at", { withTimezone: true }),
    /** When Warpcore looked into its silence, which it does once. */
    checkedAt: timestamp("checked_at", { withTimezone: true }),
  },
  (t) => [index("project_asks_from").on(t.fromSessionId, t.createdAt), index("project_asks_to").on(t.toSessionId)],
);

/** A goal several projects share: planned by the chat of the project that leads it, and started by the person's one OK. */
export const goals = pgTable(
  "goals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    /** The leading project's chat, which keeps the checklist. */
    sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    state: text("state").$type<GoalState>().notNull().default("draft"),
    alias: text("alias").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("goals_session").on(t.sessionId, t.createdAt)],
);

/** One project's part of a shared goal. How it goes is read from the ask or the thread that does it. */
export const goalParts = pgTable(
  "goal_parts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    goalId: uuid("goal_id").notNull().references(() => goals.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    words: text("words").notNull(),
    /** For a part of the leading project's own: who's in charge of its thread. */
    expert: text("expert"),
    /** The same, when its thread changes files. */
    repo: jsonb("repo").$type<TaskRepo>(),
    /** The positions of the parts it waits for, which all come before it. */
    needs: jsonb("needs").$type<number[]>().notNull().default([]),
    state: text("state").$type<GoalPartState>().notNull().default("waiting"),
    /** What does it: something asked of another project, or a thread here. */
    askId: uuid("ask_id").references(() => projectAsks.id, { onDelete: "set null" }),
    threadId: uuid("thread_id").references(() => sessions.id, { onDelete: "set null" }),
    /** What it came to, in its own words. */
    result: text("result"),
  },
  (t) => [unique("goal_parts_position").on(t.goalId, t.position)],
);

/** A step as it was written. `id` lasts through changes to the factory, so a run knows which of its steps are the same. */
export type FactoryStep = { id: string; who: string; title: string; words: string; repo: TaskRepo | null };

/** Steps a project repeats. Drafted by its chat, and only the person's press keeps them. */
export const factories = pgTable(
  "factories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    /** The chat that drafted it. The factory outlasts it. */
    sessionId: uuid("session_id").references(() => sessions.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    steps: jsonb("steps").$type<FactoryStep[]>().notNull(),
    state: text("state").$type<FactoryState>().notNull().default("draft"),
    /** How long one run may work. Null: no limit. */
    limitMinutes: integer("limit_minutes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("factories_project").on(t.projectId, t.createdAt), index("factories_session").on(t.sessionId, t.createdAt)],
);

/** An expert the person added. Theirs in every project. */
export const experts = pgTable(
  "experts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    name: text("name").notNull(),
    covers: text("covers").notNull(),
    words: text("words").notNull().default(""),
    /** The names of the workspace skills it was made from. */
    skills: jsonb("skills").$type<string[]>().notNull().default([]),
    /** Removed: kept for the chats it was in charge of. */
    removedAt: timestamp("removed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("experts_owner").on(t.ownerSub, t.createdAt)],
);

/** A field a project needed and nobody has skills for. The person is asked once, whatever project it came up in. */
export const skillOffers = pgTable(
  "skill_offers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    /** The project's chat it last came up in. */
    sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    field: text("field").notNull(),
    covers: text("covers").notNull(),
    /** Jobs that needed it so far. */
    needed: integer("needed").notNull().default(0),
    state: text("state").$type<"counting" | "asked" | "declined" | "making" | "made">().notNull().default("counting"),
    /** The thread that makes them. */
    threadId: uuid("thread_id").references(() => sessions.id, { onDelete: "set null" }),
    /** The skills there were when it began, so new ones are told apart. */
    before: jsonb("before").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("skill_offers_field").on(t.ownerSub, sql`lower(${t.field})`)],
);

/** One thing going through a factory. The same thing asked for again goes on with the same run. */
export const factoryRuns = pgTable(
  "factory_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    factoryId: uuid("factory_id").notNull().references(() => factories.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    subject: text("subject").notNull(),
    /** What was asked for, then each change since. */
    words: text("words").notNull(),
    alias: text("alias").notNull(),
    state: text("state").$type<FactoryRunState>().notNull().default("working"),
    /** Times the Checker sent it back since the person last had a say. */
    sentBack: integer("sent_back").notNull().default(0),
    /** What another project asked, when it's made for that. */
    forAskId: uuid("for_ask_id"),
    /** Stopped at its limit, not by the person. */
    atLimit: boolean("at_limit").notNull().default(false),
    /** How long its threads had worked when it last started, in ms: going on after a stop gives it the whole limit again. */
    workedBefore: bigint("worked_before", { mode: "number" }).notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("factory_runs_session").on(t.sessionId, t.createdAt), index("factory_runs_factory").on(t.factoryId, t.createdAt)],
);

/** One step of a run, with the step as it was when the run began. */
export const factoryRunSteps = pgTable(
  "factory_run_steps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id").notNull().references(() => factoryRuns.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    step: jsonb("step").$type<FactoryStep>().notNull(),
    state: text("state").$type<FactoryStepState>().notNull().default("waiting"),
    threadId: uuid("thread_id").references(() => sessions.id, { onDelete: "set null" }),
    /** A mark of all it was given. A finished step is kept while that's still the same. */
    given: text("given"),
    /** What it came to, in its own words. For the person's own step: what they decided. */
    result: text("result"),
  },
  (t) => [index("factory_run_steps_run").on(t.runId, t.position)],
);

/**
 * The run's own state. Thinking and working are both `running`: which one shows comes from whether a step
 * is open. Anything that ends a run is written once it has really ended, never on a timer.
 */
export const taskState = pgEnum("task_state", ["planned", "queued", "running", "paused", "needs_you", "done", "stopped", "failed"]);

/** A coding task. It belongs to a conversation (D7) and goes with it. */
export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    /** The project it belongs to (D17). Required: a task outlives the chat it started in. */
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    /** The conversation it started from, while that exists. Deleting the conversation keeps the task (T1.1, A6). */
    sessionId: uuid("session_id").references(() => sessions.id, { onDelete: "set null" }),
    /** Which engine runs it (D7: Claude Code first). */
    engine: text("engine").notNull().default("claude-code"),
    title: text("title").notNull(),
    /** The person's own words, and the only instructions in a task. */
    instructions: text("instructions").notNull(),
    plan: jsonb("plan").$type<string[]>().notNull(),
    alias: text("alias").notNull(),
    spendCapUsd: numeric("spend_cap_usd", { precision: 8, scale: 4 }).notNull(),
    /** inf-10: `pause`, `migrate` or `auto`, for while the desktop games. */
    policy: text("policy").$type<TaskPolicy>().notNull().default("auto"),
    urgent: boolean("urgent").notNull().default(false),
    /** Done when: the outcome the person will check, in their words. Null: none was given. */
    doneWhen: text("done_when"),
    /** `ask` or `auto`, chosen at Start: whether a permission question waits on the person. */
    autonomy: text("autonomy").$type<TaskAutonomy>().notNull().default("ask"),
    /** The base branch's commit when it started, so its review can say how far the branch has moved since. */
    baseSha: text("base_sha"),
    /** What gaming did to it, if anything. A migrated task stays on its new alias until it ends. */
    gaming: jsonb("gaming").$type<StoredGaming>(),
    spentUsd: numeric("spent_usd", { precision: 12, scale: 6 }),
    repoRemote: text("repo_remote"),
    repoBaseRef: text("repo_base_ref"),
    state: taskState("state").notNull().default("planned"),
    /** The open step, or null between steps. */
    openStep: integer("open_step"),
    stepsDone: integer("steps_done").notNull().default(0),
    /** What it waits on in `needs_you`: `{ kind: "question", question, expiresAt }` or `{ kind: "proposal", ... }`. */
    waiting: jsonb("waiting").$type<StoredWaiting>(),
    /** Where a question's run is picked up from. It holds the work so far, so it never leaves the server. */
    checkpoint: jsonb("checkpoint"),
    /** The proposal's diff, kept apart from `waiting` so lists don't carry it. */
    diff: text("diff"),
    /** The one before it, when the person asked for something more: what tells the latest change from the rest. */
    earlierDiff: text("earlier_diff"),
    /** Asked for in its chat: the newest message there it was given. Null for one made any other way. */
    askedSeq: integer("asked_seq"),
    outcome: text("outcome"),
    resolution: text("resolution"),
    /** Where accepted changes went: the commit pushed, or the pull request opened. */
    resultUrl: text("result_url"),
    /** w6-01: the workspace context picked for it, with the files' text for the run. Null without Synapse. */
    context: jsonb("context").$type<StoredContext>(),
    lastSeq: integer("last_seq").notNull().default(0),
    /** When its owner last opened it (T1.4). Changed since then reads as unread, kept apart from its state. */
    seenAt: timestamp("seen_at", { withTimezone: true }).defaultNow(),
    stopAskedAt: timestamp("stop_asked_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    /** Time spent running before the newest run began, so a question's wait doesn't count. */
    ranMs: integer("ran_ms").notNull().default(0),
    runStartedAt: timestamp("run_started_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("tasks_owner_updated").on(t.ownerSub, t.updatedAt.desc()), index("tasks_session").on(t.sessionId, t.createdAt), index("tasks_project").on(t.projectId, t.createdAt), index("tasks_state").on(t.state)],
);

export type StoredGaming = { how: "paused" | "migrated"; fromAlias: string; since: string };

export type StoredWaiting =
  | { kind: "question"; question: string; expiresAt: string }
  | { kind: "proposal"; summary: string; files: { path: string; change: "added" | "modified" | "deleted" | "renamed" }[]; reviews?: ExpertReview[] }
  /** D13's outcome rule (T1.7): it stopped on words alone, with no changes and no question. The person looks, then marks it done. */
  | { kind: "result"; summary: string }
  | StoredMonitorHold;

/** The session monitor's hold. `held` is what it was waiting on before, which Go on puts back. */
export type StoredMonitorHold = {
  kind: "monitor";
  issueId: string;
  code: string;
  title: string;
  triage: string;
  held: Exclude<StoredWaiting, StoredMonitorHold> | null;
};

/** Everything a task's engine said, and what people did about it, in order. */
export const taskEvents = pgTable(
  "task_events",
  {
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    event: jsonb("event").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("task_events_task_seq").on(t.taskId, t.seq)],
);

/** "Always for this project": a question a task may take as answered yes, for one viewer's project. */
export const taskAllowances = pgTable(
  "task_allowances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    /** Empty for conversations with no project, which then share one set. */
    projectTag: text("project_tag").notNull(),
    question: text("question").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("task_allowances_question").on(t.ownerSub, t.projectTag, t.question)],
);

/** Server-wide settings, one row each, such as D12's every-6-hours update check. Nothing secret goes here. */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * G3 (Synapse tray design): Warpcore's own Linear sign-in, for when Synapse isn't on the same system. One row for
 * the server. The client secret and the app token are sealed with SOURCES_KEY, bound to this row, so a database
 * dump alone opens neither. The secret is kept so the 30-day token renews itself; Disconnect deletes the row.
 */
export const linearConnection = pgTable("linear_connection", {
  id: text("id").primaryKey(),
  /** Who connected it, by access subject: their tasks follow in Linear. */
  ownerSub: text("owner_sub").notNull(),
  teamKey: text("team_key").notNull(),
  clientId: text("client_id").notNull(),
  /** Of an app typed in by hand. Null for a sign-in on Linear's page, which renews with `refreshSealed`. */
  secretSealed: bytes("secret_sealed"),
  refreshSealed: bytes("refresh_sealed"),
  tokenSealed: bytes("token_sealed").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Notifications on a phone or computer: the server's one signing key, and each device a person turned them on for.
 * Both sealed with SOURCES_KEY, since a device's address and keys together are what it takes to write to it. The
 * hash is only there so turning them on twice is one row.
 */
export const pushKey = pgTable("push_key", {
  id: text("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateSealed: bytes("private_sealed").notNull(),
});
export const pushDevices = pgTable(
  "push_devices",
  {
    endpointHash: text("endpoint_hash").primaryKey(),
    ownerSub: text("owner_sub").notNull(),
    deviceSealed: bytes("device_sealed").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("push_devices_owner").on(t.ownerSub)],
);

/**
 * The notifications tray. `key` is what it's about (`signin:linear`), so one thing is one row; `stamp` is which time it
 * happened, so happening again makes it new again. `clearedAt`: it stopped being true, and the row leaves the tray.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    key: text("key").notNull(),
    stamp: text("stamp").notNull(),
    kind: text("kind").$type<NotificationKind>().notNull(),
    tone: text("tone").$type<NotificationTone>().notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    /** How many things it stands for, when it counts any: more of them makes it new again. */
    count: integer("count"),
    action: jsonb("action").$type<NotificationAction>(),
    canSnooze: boolean("can_snooze").notNull().default(false),
    dueAt: timestamp("due_at", { withTimezone: true }),
    /** When it happened. */
    at: timestamp("at", { withTimezone: true }).notNull(),
    /** When the tray first had it, which is what "since you last looked" is measured by. */
    raisedAt: timestamp("raised_at", { withTimezone: true }).notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
    clearedAt: timestamp("cleared_at", { withTimezone: true }),
    /** When the person last marked it, either way: what they chose stands over what the app could tell. */
    markedAt: timestamp("marked_at", { withTimezone: true }),
  },
  (t) => [unique("notifications_key").on(t.ownerSub, t.key)],
);

/** Per person: when their tray began (what finished before is no news) and when they last opened it, on any device. */
export const notificationTrays = pgTable("notification_trays", {
  ownerSub: text("owner_sub").primaryKey(),
  since: timestamp("since", { withTimezone: true }).notNull(),
  openedAt: timestamp("opened_at", { withTimezone: true }),
});

/**
 * T3: each task's place in Linear, as the mirror last left it. Ids and what was sent, never a token
 * (TX16: the app token stays in sy-access). A row is behind once its task changed after `syncedAt`.
 */
export const linearLinks = pgTable(
  "linear_links",
  {
    taskId: uuid("task_id")
      .primaryKey()
      .references(() => tasks.id, { onDelete: "cascade" }),
    issueId: text("issue_id").notNull(),
    issueUrl: text("issue_url"),
    agentSessionId: text("agent_session_id"),
    /** The Agent status last set: todo, working, needs_input, review or done. */
    status: text("status"),
    /** What the plan and the recap were when last posted, so a sweep sends only what changed. */
    planKey: text("plan_key"),
    recapKey: text("recap_key"),
    /** The task's `updatedAt` this row matches. */
    syncedAt: timestamp("synced_at", { withTimezone: true }),
    /** The last failure, in plain words, and when to try again. */
    error: text("error"),
    retryAt: timestamp("retry_at", { withTimezone: true }),
    tries: integer("tries").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("linear_links_retry").on(t.retryAt)],
);

export const automationKind = pgEnum("automation_kind", ["reminder", "checkin", "task", "watch"]);
export const automationRunOutcome = pgEnum("automation_run_outcome", ["reminded", "asked", "started", "needs_approval", "failed", "skipped"]);

/**
 * TH.6: a saved instruction plus a schedule. `schedule` is the contract's `Schedule`; `nextRunAt` is worked out from
 * it whenever it changes or a run ends, and is null while paused or once a one-time automation has run.
 */
export const automations = pgTable(
  "automations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    kind: automationKind("kind").notNull(),
    title: text("title").notNull(),
    instructions: text("instructions").notNull().default(""),
    schedule: jsonb("schedule").$type<Schedule>().notNull(),
    enabled: boolean("enabled").notNull().default(true),
    /** A scheduled task's repo and per-run cap. */
    repoRemote: text("repo_remote"),
    spendCapUsd: numeric("spend_cap_usd"),
    /** The factory a run starts. It outlasts the factory on purpose: without it, the run says so and never becomes other work. */
    factoryId: uuid("factory_id"),
    /** The person's OK for runs that spend money or change a repo. Cleared when what it does changes. */
    approved: boolean("approved").notNull().default(false),
    nextRunAt: timestamp("next_run_at", { withTimezone: true }),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    lastOutcome: automationRunOutcome("last_outcome"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("automations_owner").on(t.ownerSub), index("automations_due").on(t.nextRunAt)],
);

/** TH.6: what each run did. A reminder's run is the notice Home shows until it's seen. */
export const automationRuns = pgTable(
  "automation_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    automationId: uuid("automation_id")
      .notNull()
      .references(() => automations.id, { onDelete: "cascade" }),
    ownerSub: text("owner_sub").notNull(),
    outcome: automationRunOutcome("outcome").notNull(),
    message: text("message").notNull(),
    /** The chat a check-in asked in. */
    sessionId: uuid("session_id").references(() => sessions.id, { onDelete: "set null" }),
    /** The task a scheduled task's run started. */
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    seenAt: timestamp("seen_at", { withTimezone: true }),
  },
  (t) => [index("automation_runs_owner").on(t.ownerSub, t.at)],
);

/**
 * An import (import canvas, decisions 8, 10-13): one run of one source into Warpcore. Its preview is kept as a file
 * beside the upload until it's run; its items say what each source thing became, so importing again shows only what
 * changed and Remove takes out exactly what it brought.
 */
export const imports = pgTable("imports", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerSub: text("owner_sub").notNull(),
  source: text("source").$type<"claude" | "claude-code" | "codex" | "agents">().notNull(),
  /** `preview` until it's run; `running`, then `done` (some items may have failed) or `failed`; `removed` after Remove. */
  state: text("state").$type<"preview" | "running" | "done" | "failed" | "removed">().notNull().default("preview"),
  /** What it brought in, by kind, and what failed. */
  counts: jsonb("counts").$type<{ projects: number; chats: number; artifacts: number; files: number; failed: number; into?: string[]; sessions?: string[] }>().notNull().default({ projects: 0, chats: 0, artifacts: 0, files: 0, failed: 0 }),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  removedAt: timestamp("removed_at", { withTimezone: true }),
  /** What it was before Remove, for Undo; and whether Remove takes its artifact files too. */
  previousState: text("previous_state").$type<"preview" | "done" | "failed">(),
  removeFiles: boolean("remove_files").notNull().default(false),
});

export const importItems = pgTable(
  "import_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    importId: uuid("import_id").notNull().references(() => imports.id, { onDelete: "cascade" }),
    /** Claude Code and Codex share `agents`: a chat's id names its app, and both work in the same repos. */
    source: text("source").$type<"claude" | "agents">().notNull(),
    kind: text("kind").$type<"project" | "chat" | "artifact" | "file">().notNull(),
    sourceId: text("source_id").notNull(),
    /** What it became: a project's or chat's id. */
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    sessionId: uuid("session_id").references(() => sessions.id, { onDelete: "set null" }),
    /** An artifact's or file's place in the project's context folder. */
    path: text("path"),
    /** The source's version as imported, so importing again can tell changed from unchanged. */
    hash: text("hash").notNull(),
    /** Whether the project existed before this import (Remove leaves those). */
    madeProject: boolean("made_project").notNull().default(false),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("import_items_source").on(t.ownerSub, t.source, t.kind, t.sourceId)],
);

/** Each person's budgets and their order (contracts/budgets.ts), read and written whole. */
export const budgets = pgTable("budgets", {
  ownerSub: text("owner_sub").primaryKey(),
  value: jsonb("value").$type<Budgets>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Tokens used, by a quarter of an hour, provider and model. GET /api/usage adds them up. */
export const usageCounts = pgTable(
  "usage_counts",
  {
    slice: timestamp("slice", { withTimezone: true }).notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    inputTokens: bigint("input_tokens", { mode: "number" }).notNull(),
    outputTokens: bigint("output_tokens", { mode: "number" }).notNull(),
    /** Null: nobody gave a price for any of it. */
    costUsd: numeric("cost_usd", { precision: 14, scale: 6 }),
  },
  (t) => [primaryKey({ columns: [t.slice, t.provider, t.model] })],
);

/**
 * Settings › Connectors: other apps a person's chats can use. The sign-in (its registration and tokens) is one value
 * sealed with SOURCES_KEY and bound to the row. Null: the app needs none.
 */
export const connectedApps = pgTable(
  "connected_apps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    name: text("name").notNull(),
    url: text("url").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    needsSignIn: boolean("needs_sign_in").notNull().default(false),
    rules: jsonb("rules").$type<AbilityRules>().notNull(),
    /** What the app said it can do, when last asked. */
    tools: jsonb("tools").$type<StoredTool[]>().notNull(),
    signInSealed: bytes("sign_in_sealed"),
    /** Whose it is, in the app's words or the person's. Empty: nobody has said. */
    account: text("account").notNull().default(""),
    /** The app's own name for the account, to tell when the same one comes back. */
    who: text("who"),
    usedBy: text("used_by").$type<AccountUse>().notNull().default("agents"),
    kind: text("kind").$type<AccountKind>(),
    /** The one project it was added for. No reference: a deleted project mustn't open it to every other. */
    onlyProject: uuid("only_project"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("connected_apps_url").on(t.ownerSub, t.url)],
);

/** Which account of an app is used where. `place` is `chat:<id>`, `project:<id>` or `default`. A null account: not used there. */
export const accountChoices = pgTable(
  "account_choices",
  {
    ownerSub: text("owner_sub").notNull(),
    place: text("place").notNull(),
    app: text("app").notNull(),
    accountId: uuid("account_id").references(() => connectedApps.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.ownerSub, t.place, t.app] })],
);
