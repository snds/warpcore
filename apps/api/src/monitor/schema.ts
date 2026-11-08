import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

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
