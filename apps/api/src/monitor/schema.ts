import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { sessions } from "../db/schema";

/**
 * The session monitor's own tables. Personal partition only until M4: each table says so in a check,
 * so a work row can't be written even by a bug.
 */
const personalOnly = (name: string) => check(`${name}_personal_only`, sql`partition = 'personal'`);

/** M1: one daily digest per viewer, as Claude gets it. */
export const monitorDigests = pgTable(
  "monitor_digests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    partition: text("partition").notNull().default("personal"),
    /** The UTC date the digest's 24 hours end on. */
    day: text("day").notNull(),
    body: text("body").notNull(),
    items: integer("items").notNull(),
    urgent: integer("urgent").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("monitor_digests_day").on(t.ownerSub, t.day), index("monitor_digests_owner").on(t.ownerSub, t.createdAt.desc()), personalOnly("monitor_digests")],
);

/**
 * M2: the issue ledger. One row per issue, by its signature. "Continuity lives in the monitor's issue
 * ledger: open issues, what we tried, what we decided."
 */
export const monitorIssues = pgTable(
  "monitor_issues",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Its ledger ID is `MON-` and this, padded. Never reused. */
    number: integer("number").generatedAlwaysAsIdentity().notNull(),
    ownerSub: text("owner_sub").notNull(),
    partition: text("partition").notNull().default("personal"),
    signature: text("signature").notNull(),
    code: text("code").notNull(),
    severity: text("severity").notNull(),
    category: text("category").notNull(),
    title: text("title").notNull(),
    /** One scrubbed quote. Cleared when the issue closes, with its links. */
    excerpt: text("excerpt"),
    count: integer("count").notNull(),
    sessions: integer("sessions").notNull(),
    firstSeen: timestamp("first_seen", { withTimezone: true }).notNull(),
    lastSeen: timestamp("last_seen", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("open"),
    notes: jsonb("notes").$type<{ at: string; by: string; text: string }[]>().notNull().default(sql`'[]'::jsonb`),
    receipt: jsonb("receipt").$type<{ kind: "check" | "confirmed"; by: string; at: string; detail: string }>(),
    digestedCount: integer("digested_count").notNull().default(0),
    linearId: text("linear_id"),
    /** w6-03: when Sean opened its triage session from the banner. Null while it's only offered. */
    triageOpenedAt: timestamp("triage_opened_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("monitor_issues_signature").on(t.ownerSub, t.signature), unique("monitor_issues_number").on(t.number), index("monitor_issues_owner").on(t.ownerSub, t.status, t.lastSeen.desc()), personalOnly("monitor_issues")],
);

/**
 * The turns behind each issue. "Link by turns, not whole files": the monitor keeps these refs, not
 * the turns; the turns stay in the conversation they belong to. Released when the issue closes.
 */
export const monitorLinks = pgTable(
  "monitor_links",
  {
    issueId: uuid("issue_id")
      .notNull()
      .references(() => monitorIssues.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    taskId: uuid("task_id"),
    ref: text("ref").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("monitor_links_ref").on(t.issueId, t.sessionId, t.ref), index("monitor_links_session").on(t.sessionId)],
);

/** M2: a review for each session that paused or ended with something above batch. */
export const monitorReviews = pgTable(
  "monitor_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    partition: text("partition").notNull().default("personal"),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    /** The latest activity it covers. */
    through: timestamp("through", { withTimezone: true }).notNull(),
    worst: text("worst").notNull(),
    issueIds: jsonb("issue_ids").$type<string[]>().notNull(),
    body: text("body").notNull(),
    /** When it went to a Claude review session. Null until Sean connects one. */
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("monitor_reviews_through").on(t.sessionId, t.through), index("monitor_reviews_owner").on(t.ownerSub, t.createdAt.desc()), personalOnly("monitor_reviews")],
);

/**
 * M3: each pause the monitor makes, once per task and issue. Sean's Go on releases it, and the same
 * finding doesn't pause that task again.
 */
export const monitorHolds = pgTable(
  "monitor_holds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    partition: text("partition").notNull().default("personal"),
    taskId: uuid("task_id").notNull(),
    issueId: text("issue_id").notNull(),
    code: text("code").notNull(),
    /** `stopping` until the run has ended, then `held` until Sean acts, then `released`. */
    state: text("state").notNull(),
    /** `stop_now`, `stop_at_step` or `hold_waiting`. */
    action: text("action").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("monitor_holds_once").on(t.taskId, t.issueId), index("monitor_holds_open").on(t.state), personalOnly("monitor_holds")],
);
