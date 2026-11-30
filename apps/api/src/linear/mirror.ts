import { and, asc, eq, gt, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { linearLinks, projects, tasks } from "../db/schema";
import { toTaskView } from "../tasks/store";
import { desiredOf, type LinearPort } from "./port";

export const taskMarker = (taskId: string) => `Warpcore task: ${taskId}`;

type MirrorOptions = {
  db: Db;
  port: LinearPort;
  /** Whose tasks go to Linear, by access subject. Empty: none. `*`: everyone's, for a one-person server. A function is read each sweep (G3: connecting Linear adds its owner). */
  owners: readonly string[] | (() => readonly string[]);
  /** For the link back from Linear to the task. */
  appUrl: string;
  /** Scrubs customer terms from every line sent (M4), even though tasks are personal. */
  clean?: (text: string) => string;
  /** How often to look. 15 s keeps a change under TX13's minute, with room for one retry. */
  everyMs?: number;
  /** Tasks per sweep. Each costs at most 5 calls, so 25 stays far under Linear's 5,000 an hour (T3.1). */
  batch?: number;
  now?: () => number;
  /** Tasks made before this are never filed, so turning the mirror on doesn't flood Linear with old work. */
  since?: Date;
};

/** Waits after a failure: 30 s, 1, 2, 4 … up to 15 min. */
const backoff = (tries: number) => Math.min(15 * 60_000, 30_000 * 2 ** Math.max(0, tries - 1));

/**
 * T3.3 and T3.4: Linear follows Warpcore. Each sweep picks the tasks that changed since their last sync
 * (or failed and are due again), works out what Linear should show, and sends only what differs. It never
 * reads back from Linear to decide anything, so a hand edit there is overwritten on the next change (TX14).
 */
export function createLinearMirror(options: MirrorOptions) {
  const { db, port } = options;
  const ownersNow = () => (typeof options.owners === "function" ? options.owners() : options.owners);
  const clean = options.clean ?? ((text: string) => text);
  const now = options.now ?? Date.now;
  const batch = options.batch ?? 25;
  const since = options.since ?? new Date(now());

  async function due() {
    const owners = ownersNow();
    if (!owners.length) return [];
    const at = new Date(now());
    return db
      .select({ task: tasks, link: linearLinks })
      .from(tasks)
      .leftJoin(linearLinks, eq(linearLinks.taskId, tasks.id))
      .leftJoin(projects, eq(projects.id, tasks.projectId))
      .where(
        and(
          owners.includes("*") ? undefined : inArray(tasks.ownerSub, [...owners]),
          or(
            // New to the mirror: made since it started, and not already over.
            // Its project can keep new tasks out of Linear (Project Settings, Connectors); one already filed keeps following.
            and(isNull(linearLinks.taskId), gte(tasks.createdAt, since), ne(tasks.state, "stopped"), or(ne(tasks.state, "done"), isNull(tasks.resolution)), or(isNull(projects.id), eq(projects.linear, true))),
            // Known, and changed since (a left join leaves syncedAt empty for unknown tasks too).
            and(isNotNull(linearLinks.taskId), or(isNull(linearLinks.syncedAt), gt(tasks.updatedAt, linearLinks.syncedAt))),
          ),
          or(isNull(linearLinks.retryAt), lte(linearLinks.retryAt, at)),
        ),
      )
      .orderBy(asc(tasks.updatedAt))
      .limit(batch);
  }

  async function syncOne(task: typeof tasks.$inferSelect, link: typeof linearLinks.$inferSelect | null) {
    const view = toTaskView(task, { sessionTitle: null, projectTag: null }, now());
    const want = desiredOf({ ...view, work: view.work! }, clean);
    let row: typeof linearLinks.$inferSelect | null | undefined = link;
    if (!row) {
      const url = `${options.appUrl.replace(/\/+$/, "")}/tasks/${task.id}`;
      const issue = await port.ensureIssue({
        marker: taskMarker(task.id),
        title: want.title,
        description: `${taskMarker(task.id)}\n\n[Open in Warpcore](${url})`,
        status: want.status,
      });
      [row] = await db
        .insert(linearLinks)
        .values({ taskId: task.id, issueId: issue.issueId, issueUrl: issue.url, status: want.status })
        .onConflictDoUpdate({ target: linearLinks.taskId, set: { issueId: issue.issueId, issueUrl: issue.url } })
        .returning();
      const session = await port.openSession({ issueId: issue.issueId, links: [{ label: "Warpcore", url }] });
      [row] = await db.update(linearLinks).set({ agentSessionId: session.agentSessionId }).where(eq(linearLinks.taskId, task.id)).returning();
    }
    if (!row!.agentSessionId) {
      const session = await port.openSession({ issueId: row!.issueId, links: [] });
      [row] = await db.update(linearLinks).set({ agentSessionId: session.agentSessionId }).where(eq(linearLinks.taskId, task.id)).returning();
    }
    const sessionId = row!.agentSessionId!;
    // Status first: it's what TX13 times.
    if (row!.status !== want.status) {
      await port.status({ issueId: row!.issueId, status: want.status });
      await db.update(linearLinks).set({ status: want.status }).where(eq(linearLinks.taskId, task.id));
    }
    if (row!.planKey !== want.planKey && want.steps.length) {
      await port.plan({ agentSessionId: sessionId, steps: want.steps });
      await db.update(linearLinks).set({ planKey: want.planKey }).where(eq(linearLinks.taskId, task.id));
    }
    if (row!.recapKey !== want.recapKey) {
      await port.activity({ agentSessionId: sessionId, ...want.activity });
    }
    await db
      .update(linearLinks)
      .set({ recapKey: want.recapKey, syncedAt: task.updatedAt, error: null, retryAt: null, tries: 0 })
      .where(eq(linearLinks.taskId, task.id));
  }

  // Tasks with no row yet can't keep their retry time in the table, so they keep it here.
  const unlinked = new Map<string, { tries: number; retryAt: number }>();

  const mirror = {
    /** One pass. Returns how many tasks it brought up to date and how many failed. */
    async sweep(): Promise<{ synced: number; failed: number }> {
      let synced = 0;
      let failed = 0;
      for (const { task, link } of await due()) {
        const held = unlinked.get(task.id);
        if (!link && held && held.retryAt > now()) continue;
        try {
          await syncOne(task, link);
          unlinked.delete(task.id);
          synced += 1;
        } catch (error) {
          failed += 1;
          const message = error instanceof Error ? error.message : String(error);
          // Only the message, never a request body: nothing secret is in either, but logs stay short.
          console.warn(`linear mirror: task ${task.id}: ${message}`);
          const tries = (link?.tries ?? held?.tries ?? 0) + 1;
          const moved = await db
            .update(linearLinks)
            .set({ error: message.slice(0, 300), tries: sql`${linearLinks.tries} + 1`, retryAt: new Date(now() + backoff(tries)) })
            .where(eq(linearLinks.taskId, task.id))
            .returning({ taskId: linearLinks.taskId });
          if (!moved.length) unlinked.set(task.id, { tries, retryAt: now() + backoff(tries) });
        }
      }
      return { synced, failed };
    },

    start(): () => void {
      if (typeof options.owners !== "function" && !options.owners.length) return () => undefined;
      let running = false;
      const timer = setInterval(() => {
        if (running) return;
        running = true;
        mirror
          .sweep()
          .catch((error) => console.warn(`linear mirror: ${error instanceof Error ? error.message : String(error)}`))
          .finally(() => (running = false));
      }, options.everyMs ?? 15_000);
      timer.unref?.();
      return () => clearInterval(timer);
    },
  };
  return mirror;
}
