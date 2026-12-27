import { and, eq, inArray, lt } from "drizzle-orm";
import { type AppNotification, type NotificationAction, type NotificationKind, type NotificationTone, TONE_ORDER } from "@warpcore/contracts/notifications";
import type { Db } from "../db/client";
import { notifications, notificationTrays } from "../db/schema";

/** Something true now, or that finished. */
export type Fact = {
  /** What it's about, after its source's name: `linear` in `signin:linear`. */
  id: string;
  /** Which time it happened. A new one is new again: unread, and out of any snooze. */
  stamp: string;
  kind: NotificationKind;
  tone: NotificationTone;
  title: string;
  body: string;
  action: NotificationAction | null;
  canSnooze?: boolean;
  count?: number;
  dueAt?: Date | null;
  at?: Date;
  /** Already seen somewhere else in the app, and when. */
  seenAt?: Date | null;
};

/** Who is asking. `owner` is unknown when nobody is: a look for what to send to a phone. */
export type Viewer = { sub: string; owner: boolean | null };
export type Look = Viewer & {
  /** Nothing that finished before this is news. */
  since: Date;
  now: Date;
  /** The person asked to look again: no answer kept from before. */
  fresh: boolean;
};
/** What a source knows now. Null: it can't say, so what the tray already has stays. */
export type Source = { name: string; read: (look: Look) => Promise<Fact[] | null> };

export const KEEP_DAYS = 30;
const DAY_MS = 86_400_000;

export type Row = typeof notifications.$inferSelect;
export type SnoozeAnswer = "ok" | "not_found" | "refused";

const snoozing = (row: Row, now: Date) => row.snoozedUntil !== null && row.snoozedUntil > now;
/** When it came, or came back. */
const cameAt = (row: Row, from: Date) => (row.snoozedUntil && row.snoozedUntil > from ? row.snoozedUntil : from);

export function toNotification(row: Row, openedAt: Date | null, now: Date): AppNotification {
  const away = snoozing(row, now);
  return {
    id: row.id,
    kind: row.kind,
    tone: row.tone,
    title: row.title,
    body: row.body,
    at: (away ? row.at : cameAt(row, row.at)).toISOString(),
    dueAt: row.dueAt?.toISOString() ?? null,
    unread: row.readAt === null,
    fresh: !away && row.readAt === null && (openedAt === null || cameAt(row, row.raisedAt) > openedAt),
    snoozedUntil: away ? row.snoozedUntil!.toISOString() : null,
    canSnooze: row.canSnooze,
    action: row.action,
  };
}

/** As text to compare. The database gives JSON back with its keys in an order of its own. */
const told = (value: unknown) => JSON.stringify(value, value && typeof value === "object" ? Object.keys(value).sort() : undefined);

const inOrder = (a: AppNotification, b: AppNotification) =>
  Number(b.unread) - Number(a.unread) || (a.unread ? TONE_ORDER.indexOf(a.tone) - TONE_ORDER.indexOf(b.tone) : 0) || b.at.localeCompare(a.at);

/**
 * Each person's tray. Nothing in the app has to remember to add to it: a look asks every source what's true, adds
 * what's new, and clears what no longer holds. What the person did with each one is the only thing kept.
 */
export function createTray({ db, sources, clock = () => new Date() }: { db: Db; sources: Source[]; clock?: () => Date }) {
  const mine = (sub: string) => eq(notifications.ownerSub, sub);

  async function trayOf(sub: string, now: Date) {
    await db.insert(notificationTrays).values({ ownerSub: sub, since: now }).onConflictDoNothing();
    const [tray] = await db.select().from(notificationTrays).where(eq(notificationTrays.ownerSub, sub));
    return tray!;
  }

  /** Asks every source, and answers what is new since the last look. */
  async function look(viewer: Viewer, fresh = false): Promise<Row[]> {
    const now = clock();
    const oldest = new Date(now.getTime() - KEEP_DAYS * DAY_MS);
    const tray = await trayOf(viewer.sub, now);
    const since = tray.since > oldest ? tray.since : oldest;
    const answers = await Promise.all(
      sources.map(async (source) => ({
        name: source.name,
        facts: await source.read({ ...viewer, since, now, fresh }).catch((error: unknown) => {
          console.error(`notifications: ${source.name} couldn't be read: ${error instanceof Error ? error.name : "unknown"}`);
          return null;
        }),
      })),
    );
    const had = new Map((await db.select().from(notifications).where(mine(viewer.sub))).map((row) => [row.key, row]));
    const raised: Row[] = [];
    for (const { name, facts } of answers) {
      if (!facts) continue;
      const held = new Set<string>();
      for (const fact of facts) {
        const key = `${name}:${fact.id}`;
        held.add(key);
        const row = had.get(key);
        const words = {
          kind: fact.kind,
          tone: fact.tone,
          title: fact.title,
          body: fact.body,
          count: fact.count ?? null,
          action: fact.action,
          canSnooze: fact.canSnooze ?? false,
          dueAt: fact.dueAt ?? null,
        };
        const again = !row || row.clearedAt !== null || row.stamp !== fact.stamp || (fact.count ?? 0) > (row.count ?? 0);
        if (again) {
          const start = { ...words, stamp: fact.stamp, at: fact.at ?? now, raisedAt: now, readAt: fact.seenAt ?? null, snoozedUntil: null, clearedAt: null, markedAt: null };
          // Two devices can look at once: the second one finds the row there and leaves it.
          const [made] = row
            ? await db.update(notifications).set(start).where(and(eq(notifications.id, row.id), eq(notifications.raisedAt, row.raisedAt))).returning()
            : await db.insert(notifications).values({ ...start, ownerSub: viewer.sub, key }).onConflictDoNothing().returning();
          if (made && made.readAt === null) raised.push(made);
          continue;
        }
        const seen = fact.seenAt && row.readAt === null && (row.markedAt === null || fact.seenAt > row.markedAt) ? { readAt: fact.seenAt } : {};
        const changed = "readAt" in seen || Object.entries(words).some(([k, v]) => told(v) !== told(row[k as keyof typeof words]));
        if (changed) await db.update(notifications).set({ ...words, ...seen }).where(eq(notifications.id, row.id));
      }
      const gone = [...had.values()].filter((row) => row.key.startsWith(`${name}:`) && row.clearedAt === null && !held.has(row.key)).map((row) => row.id);
      if (gone.length) await db.update(notifications).set({ clearedAt: now }).where(inArray(notifications.id, gone));
    }
    await db.delete(notifications).where(and(mine(viewer.sub), lt(notifications.clearedAt, oldest)));
    return raised;
  }

  return {
    look,

    async list(viewer: Viewer, fresh = false): Promise<AppNotification[]> {
      await look(viewer, fresh);
      const now = clock();
      const { openedAt } = await trayOf(viewer.sub, now);
      const rows = await db.select().from(notifications).where(mine(viewer.sub));
      return rows
        .filter((row) => row.clearedAt === null)
        .map((row) => toNotification(row, openedAt, now))
        .sort(inOrder);
    },

    /** The tray was opened: the bell's mark goes, on every device. */
    async opened(sub: string): Promise<void> {
      const now = clock();
      await trayOf(sub, now);
      await db.update(notificationTrays).set({ openedAt: now }).where(eq(notificationTrays.ownerSub, sub));
    },

    async mark(sub: string, ids: string[], read: boolean): Promise<void> {
      const now = clock();
      await db.update(notifications).set({ readAt: read ? now : null, markedAt: now }).where(and(mine(sub), inArray(notifications.id, ids)));
    },

    /** Away until a time, or back now. Either way it's unread when it's next in the list. */
    async snooze(sub: string, id: string, until: Date | null): Promise<SnoozeAnswer> {
      const now = clock();
      const [row] = await db.select().from(notifications).where(and(mine(sub), eq(notifications.id, id)));
      if (!row || row.clearedAt) return "not_found";
      if (until && (!row.canSnooze || until <= now || (row.dueAt && until > row.dueAt) || until.getTime() > now.getTime() + 366 * DAY_MS)) return "refused";
      await db.update(notifications).set({ snoozedUntil: until, readAt: null, markedAt: now }).where(eq(notifications.id, id));
      return "ok";
    },
  };
}
export type Tray = ReturnType<typeof createTray>;
