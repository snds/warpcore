import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, or } from "drizzle-orm";
import type { Automation, AutomationRun, CreateAutomationRequest, RunOutcome, Schedule, UpdateAutomationRequest } from "@warpcore/contracts";
import type { Db } from "../db/client";
import { automationRuns, automations, factories, projects } from "../db/schema";
import { nextRun } from "./schedule";

export type AutomationRow = typeof automations.$inferSelect;
export type AutomationRunRow = typeof automationRuns.$inferSelect;

export function toAutomation(row: AutomationRow): Automation {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    instructions: row.instructions,
    projectId: row.projectId,
    schedule: row.schedule,
    enabled: row.enabled,
    repo: row.repoRemote,
    spendCapUsd: row.spendCapUsd === null ? null : Number(row.spendCapUsd),
    factoryId: row.factoryId,
    approved: row.approved,
    nextRunAt: row.nextRunAt?.toISOString() ?? null,
    lastRunAt: row.lastRunAt?.toISOString() ?? null,
    lastOutcome: row.lastOutcome,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toRun(row: AutomationRunRow, automation: Pick<AutomationRow, "kind" | "title">): AutomationRun {
  return {
    id: row.id,
    automationId: row.automationId,
    kind: automation.kind,
    title: automation.title,
    outcome: row.outcome,
    message: row.message,
    at: row.at.toISOString(),
    sessionId: row.sessionId,
    taskId: row.taskId,
    seenAt: row.seenAt?.toISOString() ?? null,
  };
}

/** When it runs next, from now: never while paused. */
const plan = (schedule: Schedule, enabled: boolean, now: Date) => (enabled ? nextRun(schedule, now) : null);

/** Automations and their runs, always through their owner: someone else's looks like one that doesn't exist. */
export function createAutomationStore(db: Db, clock: () => Date = () => new Date()) {
  /** A project the person owns, or "missing". */
  async function ownsProject(ownerSub: string, projectId: string | null | undefined): Promise<boolean> {
    if (!projectId) return true;
    const [row] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.ownerSub, ownerSub), eq(projects.id, projectId)));
    return !!row;
  }

  /** A factory the project keeps, or none at all. */
  async function hasFactory(ownerSub: string, it: { kind: string; projectId?: string | null; factoryId?: string | null }): Promise<boolean> {
    if (!it.factoryId) return true;
    if (it.kind !== "task" || !it.projectId) return false;
    const [row] = await db.select({ id: factories.id }).from(factories).where(and(eq(factories.ownerSub, ownerSub), eq(factories.id, it.factoryId), eq(factories.projectId, it.projectId), eq(factories.state, "kept")));
    return !!row;
  }

  return {
    async list(ownerSub: string): Promise<AutomationRow[]> {
      return db.select().from(automations).where(eq(automations.ownerSub, ownerSub)).orderBy(asc(automations.createdAt));
    },

    async get(ownerSub: string, id: string): Promise<AutomationRow | null> {
      const [row] = await db.select().from(automations).where(and(eq(automations.ownerSub, ownerSub), eq(automations.id, id)));
      return row ?? null;
    },

    async create(ownerSub: string, request: CreateAutomationRequest): Promise<AutomationRow | "no_project" | "no_factory"> {
      if (!(await ownsProject(ownerSub, request.projectId))) return "no_project";
      if (!(await hasFactory(ownerSub, request))) return "no_factory";
      const now = clock();
      const [row] = await db
        .insert(automations)
        .values({
          ownerSub,
          kind: request.kind,
          title: request.title,
          instructions: request.instructions ?? "",
          projectId: request.projectId ?? null,
          schedule: request.schedule,
          enabled: request.enabled,
          repoRemote: request.repo ?? null,
          spendCapUsd: request.spendCapUsd == null ? null : String(request.spendCapUsd),
          factoryId: request.factoryId ?? null,
          nextRunAt: plan(request.schedule, request.enabled, now),
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return row!;
    },

    async update(ownerSub: string, id: string, change: UpdateAutomationRequest): Promise<AutomationRow | null | "no_project" | "no_factory"> {
      const current = await this.get(ownerSub, id);
      if (!current) return null;
      if (change.projectId !== undefined && !(await ownsProject(ownerSub, change.projectId))) return "no_project";
      // One that lost its factory can still be renamed or paused.
      if ((change.projectId !== undefined || change.factoryId !== undefined) && !(await hasFactory(ownerSub, { ...current, ...change }))) return "no_factory";
      const now = clock();
      const schedule = change.schedule ?? current.schedule;
      const enabled = change.enabled ?? current.enabled;
      // A new instruction, repo, cap or factory is a new thing to say yes to.
      const what = change.instructions !== undefined || change.repo !== undefined || change.spendCapUsd !== undefined || change.factoryId !== undefined;
      const [row] = await db
        .update(automations)
        .set({
          ...(change.title !== undefined && { title: change.title }),
          ...(change.instructions !== undefined && { instructions: change.instructions }),
          ...(change.projectId !== undefined && { projectId: change.projectId }),
          ...(change.repo !== undefined && { repoRemote: change.repo }),
          ...(change.spendCapUsd !== undefined && { spendCapUsd: change.spendCapUsd === null ? null : String(change.spendCapUsd) }),
          ...(change.factoryId !== undefined && { factoryId: change.factoryId }),
          ...(what && { approved: false }),
          schedule,
          enabled,
          nextRunAt: plan(schedule, enabled, now),
          updatedAt: now,
        })
        .where(and(eq(automations.ownerSub, ownerSub), eq(automations.id, id)))
        .returning();
      return row ?? null;
    },

    /** The person's OK for runs that spend money or change a repo. */
    async approve(ownerSub: string, id: string): Promise<AutomationRow | null> {
      const [row] = await db
        .update(automations)
        .set({ approved: true, updatedAt: clock() })
        .where(and(eq(automations.ownerSub, ownerSub), eq(automations.id, id)))
        .returning();
      return row ?? null;
    },

    async remove(ownerSub: string, id: string): Promise<boolean> {
      const rows = await db.delete(automations).where(and(eq(automations.ownerSub, ownerSub), eq(automations.id, id))).returning({ id: automations.id });
      return rows.length > 0;
    },

    /**
     * Every switched-on automation whose time has come, oldest first, across all owners. One whose project
     * is inactive waits (TH.3): it runs once when the project is made active again, then keeps its times.
     */
    async due(limit = 50): Promise<AutomationRow[]> {
      const active = db.select({ id: projects.id }).from(projects).where(isNull(projects.archivedAt));
      return db
        .select()
        .from(automations)
        .where(and(eq(automations.enabled, true), isNotNull(automations.nextRunAt), lte(automations.nextRunAt, clock()), or(isNull(automations.projectId), inArray(automations.projectId, active))))
        .orderBy(asc(automations.nextRunAt))
        .limit(limit);
    },

    /**
     * Records a run and plans the next one from now, in one step. A scheduled run claims its slot first:
     * `expected` is the `nextRunAt` it was picked for, and if another worker already moved it, nothing is recorded.
     */
    async recordRun(row: AutomationRow, outcome: RunOutcome, message: string, expected?: Date | null, links: { sessionId?: string | null; taskId?: string | null; seen?: boolean } = {}): Promise<{ run: AutomationRunRow; automation: AutomationRow } | null> {
      const now = clock();
      return db.transaction(async (tx) => {
        const slot = expected === undefined ? undefined : expected === null ? isNull(automations.nextRunAt) : eq(automations.nextRunAt, expected);
        const [automation] = await tx
          .update(automations)
          .set({ lastRunAt: now, lastOutcome: outcome, nextRunAt: plan(row.schedule, row.enabled, now), updatedAt: now })
          .where(and(eq(automations.id, row.id), slot))
          .returning();
        if (!automation) return null;
        const [run] = await tx.insert(automationRuns).values({ automationId: row.id, ownerSub: row.ownerSub, outcome, message, at: now, sessionId: links.sessionId ?? null, taskId: links.taskId ?? null, seenAt: links.seen ? now : null }).returning();
        return { run: run!, automation };
      });
    },

    /** The store's clock, so the scheduler judges lateness by the same time it plans with. */
    now: clock,

    /** The task its newest run started, if any: a scheduled task never overlaps itself. */
    async lastTaskId(automationId: string): Promise<string | null> {
      const [run] = await db
        .select({ taskId: automationRuns.taskId })
        .from(automationRuns)
        .where(and(eq(automationRuns.automationId, automationId), isNotNull(automationRuns.taskId)))
        .orderBy(desc(automationRuns.at))
        .limit(1);
      return run?.taskId ?? null;
    },

    /** The person's runs, newest first, each with its automation's kind and title. */
    async runs(ownerSub: string, opts: { unseen?: boolean; limit?: number } = {}) {
      return db
        .select({ run: automationRuns, kind: automations.kind, title: automations.title })
        .from(automationRuns)
        .innerJoin(automations, eq(automations.id, automationRuns.automationId))
        .where(and(eq(automationRuns.ownerSub, ownerSub), opts.unseen ? isNull(automationRuns.seenAt) : undefined))
        .orderBy(desc(automationRuns.at))
        .limit(opts.limit ?? 50);
    },

    async markSeen(ownerSub: string, runId: string): Promise<boolean> {
      const rows = await db
        .update(automationRuns)
        .set({ seenAt: clock() })
        .where(and(eq(automationRuns.ownerSub, ownerSub), eq(automationRuns.id, runId), isNull(automationRuns.seenAt)))
        .returning({ id: automationRuns.id });
      if (rows.length) return true;
      const [seen] = await db.select({ id: automationRuns.id }).from(automationRuns).where(and(eq(automationRuns.ownerSub, ownerSub), eq(automationRuns.id, runId)));
      return !!seen;
    },
  };
}

export type AutomationStore = ReturnType<typeof createAutomationStore>;
