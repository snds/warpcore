import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { sessions } from "../db/schema";

/**
 * The session monitor's own tables. Each says which partition it holds in a check, so a row of the other
 * can't be written even by a bug. M4's work store is separate tables with their own checks: "Work and
 * personal transcripts live in separate encrypted stores."
 */
const personalOnly = (name: string) => check(`${name}_personal_only`, sql`partition = 'personal'`);
const workOnly = (name: string) => check(`${name}_work_only`, sql`partition = 'work'`);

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
    /** M4: when it went to a Claude review session. Null until Sean connects one. */
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("monitor_digests_day").on(t.ownerSub, t.day), index("monitor_digests_owner").on(t.ownerSub, t.createdAt.desc()), personalOnly("monitor_digests")],
);

/**
 * M2: the issue ledger. One row per issue, by its signature. "Continuity lives in the monitor's issue
 * ledger: open issues, what we tried, what we decided." Its columns are the same in both stores, so one
 * ledger serves both.
 */
const issueColumns = (partition: "personal" | "work") => ({
    id: uuid("id").primaryKey().defaultRandom(),
    /** Its ledger ID is `MON-` and this, padded. Never reused. */
    number: integer("number").generatedAlwaysAsIdentity().notNull(),
    ownerSub: text("owner_sub").notNull(),
    partition: text("partition").notNull().default(partition),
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
  });

export const monitorIssues = pgTable("monitor_issues", issueColumns("personal"), (t) => [
  unique("monitor_issues_signature").on(t.ownerSub, t.signature),
  unique("monitor_issues_number").on(t.number),
  index("monitor_issues_owner").on(t.ownerSub, t.status, t.lastSeen.desc()),
  personalOnly("monitor_issues"),
]);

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
  // M4: a hold carries IDs and a rule code, never session text, so one table serves both partitions.
  (t) => [unique("monitor_holds_once").on(t.taskId, t.issueId), index("monitor_holds_open").on(t.state), check("monitor_holds_partition", sql`partition in ('personal', 'work')`)],
);

/**
 * M4's work store. dec-01: "Storage is the monitor's own encrypted work store." Quotes and review text
 * are sealed with MONITOR_WORK_KEY, bound to their owner and row, so a database dump opens nothing.
 * Without the key there is no work store, and work sessions aren't collected at all.
 */
export const monitorWorkIssues = pgTable("monitor_work_issues", issueColumns("work"), (t) => [
  unique("monitor_work_issues_signature").on(t.ownerSub, t.signature),
  unique("monitor_work_issues_number").on(t.number),
  index("monitor_work_issues_owner").on(t.ownerSub, t.status, t.lastSeen.desc()),
  workOnly("monitor_work_issues"),
]);

export const monitorWorkLinks = pgTable(
  "monitor_work_links",
  {
    issueId: uuid("issue_id")
      .notNull()
      .references(() => monitorWorkIssues.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    taskId: uuid("task_id"),
    ref: text("ref").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("monitor_work_links_ref").on(t.issueId, t.sessionId, t.ref), index("monitor_work_links_session").on(t.sessionId)],
);

export const monitorWorkReviews = pgTable(
  "monitor_work_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    partition: text("partition").notNull().default("work"),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    through: timestamp("through", { withTimezone: true }).notNull(),
    worst: text("worst").notNull(),
    issueIds: jsonb("issue_ids").$type<string[]>().notNull(),
    /** Sealed. */
    body: text("body").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("monitor_work_reviews_through").on(t.sessionId, t.through), index("monitor_work_reviews_owner").on(t.ownerSub, t.createdAt.desc()), workOnly("monitor_work_reviews")],
);

/** M4: the weekly report, one per owner, partition and week. A work report's body is sealed. */
export const monitorWeekly = pgTable(
  "monitor_weekly",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerSub: text("owner_sub").notNull(),
    partition: text("partition").notNull(),
    /** The Monday the report's week starts on. */
    week: text("week").notNull(),
    body: text("body").notNull(),
    velocityDropping: boolean("velocity_dropping").notNull(),
    openFixes: integer("open_fixes").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("monitor_weekly_week").on(t.ownerSub, t.partition, t.week), check("monitor_weekly_partition", sql`partition in ('personal', 'work')`)],
);
