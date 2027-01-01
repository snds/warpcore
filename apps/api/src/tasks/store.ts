import { and, asc, desc, eq, gt, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { combineOf, type Checkpoint, type CreateTaskRequest, draftPlan, recapOf, STATE_LOOK, workStateOf, type EngineEvent, isPermissionQuestion, parseAsk, type TaskLifecycleEvent, type TaskRunState, type TaskTraceEntry, type TaskView, taskTitle } from "@warpcore/contracts";
import type { OwnExpert } from "@warpcore/contracts/project-asks";
import type { Db } from "../db/client";
import { contextView, type StoredContext } from "../workspace/context";
import { experts, projects, sessions, type StoredWaiting, taskAllowances, taskEvents, tasks } from "../db/schema";
import { createProjectStore } from "../projects/store";
import { isPlainYes } from "./work-tools";

export type TaskRow = typeof tasks.$inferSelect;
export type TaskEvent = EngineEvent | TaskLifecycleEvent;
type StoredState = TaskRow["state"];

/** What the view needs to know about Accept for a task: why it can't, or what it will do. */
export type ApplyInfo = { blockedFor(task: Pick<TaskRow, "repoRemote">): string | null; conductFor(task: Pick<TaskRow, "repoRemote">): "push" | "pull_request" | null };

const TRACE_PAGE = 2000;

/** The lifecycle the app shows, from what the server stores. */
export function runStateOf(row: Pick<TaskRow, "state" | "openStep">): TaskRunState {
  if (row.state === "running") return row.openStep === null ? "thinking" : "working";
  return row.state;
}

/** A question as the person sees it: offered answers become choices, and a yes-or-no one stays allow-or-deny. */
function askView(line: string, expiresInMs: number): Extract<NonNullable<TaskView["waiting"]>, { kind: "question" }> {
  const { question, choices } = parseAsk(line);
  const permission = choices.length === 0 && isPermissionQuestion(question);
  return { kind: "question", question, choices, permission, expiresInMs };
}

export function toTaskView(row: TaskRow, session: { sessionTitle: string | null; projectTag: string | null }, now = Date.now(), apply: ApplyInfo | null = null): TaskView {
  const view = baseView(row, session, now, apply);
  // T1.4: the one state set, derived here so every surface shows the same thing.
  const state = workStateOf(view);
  return { ...view, work: { state, group: STATE_LOOK[state].group, recap: recapOf(view), unread: row.seenAt === null || row.updatedAt.getTime() > row.seenAt.getTime() } };
}

const combines = (instructions: string) => {
  const found = combineOf(instructions);
  return found && { combines: found.skills };
};

function baseView(row: TaskRow, session: { sessionTitle: string | null; projectTag: string | null }, now: number, apply: ApplyInfo | null): Omit<TaskView, "work"> {
  const state = runStateOf(row);
  const waiting = row.waiting;
  const running = row.runStartedAt ? Math.max(0, now - row.runStartedAt.getTime()) : 0;
  return {
    id: row.id,
    sessionId: row.sessionId,
    projectId: row.projectId,
    engine: row.engine,
    sessionTitle: session.sessionTitle,
    title: row.title,
    instructions: row.instructions,
    plan: row.plan,
    state,
    stopping: row.stopAskedAt !== null && (row.state === "running" || row.state === "queued"),
    progress: state === "working" && row.openStep !== null ? { step: row.stepsDone + 1, of: Math.max(row.plan.length, row.stepsDone + 1) } : null,
    stepsDone: row.stepsDone,
    alias: row.alias,
    policy: row.policy,
    urgent: row.urgent,
    doneWhen: row.doneWhen ?? null,
    autonomy: row.autonomy,
    asked: row.askedSeq !== null,
    gaming: row.gaming ?? null,
    spendCapUsd: Number(row.spendCapUsd),
    spentUsd: row.spentUsd === null ? null : Number(row.spentUsd),
    repo: row.repoRemote && row.repoBaseRef ? { remote: row.repoRemote, baseRef: row.repoBaseRef } : null,
    projectTag: session.projectTag,
    waiting:
      row.state !== "needs_you" || !waiting
        ? null
        : waiting.kind === "question"
          ? askView(waiting.question, Math.max(0, new Date(waiting.expiresAt).getTime() - now))
          : waiting.kind === "result"
            ? { kind: "result", summary: waiting.summary }
          : waiting.kind === "monitor"
            ? { kind: "monitor", issueId: waiting.issueId, code: waiting.code, title: waiting.title, triage: waiting.triage, resumable: waiting.held !== null }
            : {
              kind: "proposal",
              summary: waiting.summary,
              files: waiting.files,
              applyBlocked: apply ? apply.blockedFor(row) : "Accept isn't set up on this server. Save the patch to apply it yourself.",
              applyAs: apply?.conductFor(row) ?? null,
              ...(waiting.reviews && { reviews: waiting.reviews }),
            },
    outcome: row.outcome,
    resolution: row.resolution === "rejected" || row.resolution === "applied" ? row.resolution : row.resolution === "undone" ? "applied" : null,
    ...(row.resolution === "undone" && { undone: true }),
    ...(row.askedSeq !== null && combines(row.instructions)),
    resultUrl: row.resultUrl,
    context: contextView(row.context),
    elapsedMs: row.startedAt ? Math.round(row.ranMs + running) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** A proposal's diff is fetched on its own; everything else in the trace is small enough to list. */
const forTrace = (event: TaskEvent): TaskEvent => (event.type === "proposal" ? { ...event, diff: "" } : event);

/**
 * Tasks, always through their owner, except for the runner's own writes, which only it makes. Someone
 * else's task looks exactly like one that doesn't exist.
 */
export function createTaskStore(db: Db) {
  const owned = (ownerSub: string, id: string) => and(eq(tasks.id, id), eq(tasks.ownerSub, ownerSub));

  const projectStore = createProjectStore(db);
  /** The task's project name is its tag, as before; Unsorted reads as no tag, as a chat in no project did. */
  const tagOf = sql<string | null>`case when ${projects.unsorted} then null else ${projects.name} end`;

  const withSession = () =>
    db
      .select({ task: tasks, sessionTitle: sessions.title, projectTag: tagOf })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .leftJoin(sessions, eq(sessions.id, tasks.sessionId));

  return {
    /** Null if the conversation isn't the viewer's. */
    async create(ownerSub: string, sessionId: string, request: CreateTaskRequest, context: StoredContext | null = null, asked: { seq: number; title: string } | null = null): Promise<TaskRow | null> {
      const [session] = await db
        .select({ id: sessions.id, projectId: sessions.projectId })
        .from(sessions)
        .where(and(eq(sessions.id, sessionId), eq(sessions.ownerSub, ownerSub)));
      if (!session) return null;
      // Every task has a project (D17): its chat's, or the person's Unsorted one.
      const projectId = session.projectId ?? (await projectStore.unsorted(ownerSub)).id;
      // A task that names no repo starts in its project's default one, when it has one (Project Settings).
      const repo = request.repo ?? (await projectStore.defaultRepo(ownerSub, projectId));
      const [row] = await db
        .insert(tasks)
        .values({
          ownerSub,
          projectId,
          sessionId,
          title: asked?.title ?? taskTitle(request.instructions),
          askedSeq: asked?.seq ?? null,
          instructions: request.instructions,
          plan: request.plan ?? draftPlan(request.instructions),
          alias: request.alias,
          spendCapUsd: String(request.spendCapUsd),
          policy: request.policy,
          urgent: request.urgent,
          repoRemote: repo?.remote ?? null,
          repoBaseRef: repo?.baseRef ?? null,
          context,
        })
        .returning();
      return row!;
    },

    async get(ownerSub: string, id: string) {
      const [row] = await withSession().where(owned(ownerSub, id));
      return row ?? null;
    },

    /** What was last asked for in a chat, or null. */
    async lastAsked(sessionId: string): Promise<TaskRow | null> {
      const [row] = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.sessionId, sessionId), isNotNull(tasks.askedSeq)))
        .orderBy(desc(tasks.createdAt), desc(tasks.id))
        .limit(1);
      return row ?? null;
    },

    /** The runner's view: no owner check, since it only ever has ids it was given by an owner's request. */
    async load(id: string): Promise<(TaskRow & { projectTag: string | null; /** What the person says of all work in its project. */ projectInstructions: string; /** Who's in charge of the chat it's for. */ expert: string | null; /** When it's one the person added: what it is. */ ownExpert: (Pick<OwnExpert, "name" | "covers" | "words"> & { skills: string[] }) | null }) | null> {
      const [row] = await db
        .select({ task: tasks, projectTag: tagOf, projectInstructions: projects.instructions, expert: sessions.expert, own: { name: experts.name, covers: experts.covers, words: experts.words, skills: experts.skills } })
        .from(tasks)
        .innerJoin(projects, eq(projects.id, tasks.projectId))
        .leftJoin(sessions, eq(sessions.id, tasks.sessionId))
        .leftJoin(experts, and(eq(sql`${experts.id}::text`, sessions.expert), eq(experts.ownerSub, tasks.ownerSub)))
        .where(eq(tasks.id, id));
      return row ? { ...row.task, projectTag: row.projectTag, projectInstructions: row.projectInstructions, expert: row.expert, ownExpert: row.own } : null;
    },

    async list(ownerSub: string, filter: { sessionId?: string; states?: StoredState[] } = {}) {
      return withSession()
        .where(and(eq(tasks.ownerSub, ownerSub), filter.sessionId ? eq(tasks.sessionId, filter.sessionId) : undefined, filter.states ? inArray(tasks.state, filter.states) : undefined))
        .orderBy(desc(tasks.updatedAt), desc(tasks.id))
        .limit(200);
    },

    /** The newest pull requests its owner's work opened, or commits it pushed, by address. */
    async results(ownerSub: string, since: Date) {
      const rows = await db
        .select({ taskId: tasks.id, sessionId: tasks.sessionId, projectId: tasks.projectId, url: tasks.resultUrl })
        .from(tasks)
        .where(and(eq(tasks.ownerSub, ownerSub), isNotNull(tasks.resultUrl), gt(tasks.updatedAt, since)))
        .orderBy(desc(tasks.updatedAt))
        .limit(100);
      return rows.flatMap(({ url, ...row }) => (url ? [{ ...row, url }] : []));
    },

    async trace(id: string): Promise<TaskTraceEntry[]> {
      const rows = await db.select().from(taskEvents).where(eq(taskEvents.taskId, id)).orderBy(asc(taskEvents.seq)).limit(TRACE_PAGE);
      return rows.map((row) => ({ seq: row.seq, at: row.createdAt.toISOString(), event: forTrace(row.event as TaskEvent) }));
    },

    /** Its owner opened it (T1.4): it reads as unread again only when it next changes. */
    /** Deletes the task and its trace (events cascade). Only once it has ended; the route checks that first. */
    async remove(ownerSub: string, id: string): Promise<boolean> {
      const gone = await db.delete(tasks).where(owned(ownerSub, id)).returning({ id: tasks.id });
      return gone.length > 0;
    },

    async markSeen(ownerSub: string, id: string): Promise<boolean> {
      const rows = await db.update(tasks).set({ seenAt: sql`greatest(now(), ${tasks.updatedAt})` }).where(owned(ownerSub, id)).returning({ id: tasks.id });
      return rows.length > 0;
    },

    /** What it takes to read a file as it was when the work started. */
    async startedFrom(ownerSub: string, id: string): Promise<{ remote: string; branch: string; commit: string | null } | null> {
      const [row] = await db.select({ remote: tasks.repoRemote, branch: tasks.repoBaseRef, commit: tasks.baseSha }).from(tasks).where(owned(ownerSub, id));
      return row?.remote && row.branch ? { remote: row.remote, branch: row.branch, commit: row.commit } : null;
    },

    async diff(ownerSub: string, id: string): Promise<{ diff: string; earlier: string | null } | null> {
      const [row] = await db.select({ diff: tasks.diff, earlier: tasks.earlierDiff }).from(tasks).where(owned(ownerSub, id));
      return row?.diff ? { diff: row.diff, earlier: row.earlier } : null;
    },

    /** Only while it's still planned. */
    async setBaseSha(id: string, sha: string) {
      await db.update(tasks).set({ baseSha: sha }).where(eq(tasks.id, id));
    },

    async updatePlan(ownerSub: string, id: string, change: { plan?: string[]; instructions?: string; doneWhen?: string | null; context?: StoredContext | null }): Promise<TaskRow | null> {
      const [row] = await db
        .update(tasks)
        .set({ ...(change.plan ? { plan: change.plan } : {}), ...(change.instructions ? { instructions: change.instructions, title: taskTitle(change.instructions) } : {}), ...(change.context !== undefined ? { context: change.context } : {}), ...(change.doneWhen !== undefined ? { doneWhen: change.doneWhen } : {}), updatedAt: sql`now()` })
        .where(and(owned(ownerSub, id), eq(tasks.state, "planned")))
        .returning();
      return row ?? null;
    },

    /**
     * Moves a task on, but only from the states given, so two requests can't both win. Returns the row
     * as it now is, or null if it wasn't in one of them.
     */
    async transition(id: string, from: StoredState[], change: Partial<Omit<TaskRow, "id" | "ownerSub" | "sessionId">>): Promise<TaskRow | null> {
      const [row] = await db
        .update(tasks)
        .set({ ...change, updatedAt: sql`now()` })
        .where(and(eq(tasks.id, id), inArray(tasks.state, from)))
        .returning();
      return row ?? null;
    },

    async set(id: string, change: Partial<Omit<TaskRow, "id" | "ownerSub" | "sessionId">>): Promise<void> {
      await db
        .update(tasks)
        .set({ ...change, updatedAt: sql`now()` })
        .where(eq(tasks.id, id));
    },

    /** How often its changes went back to it since the person last said something. */
    async sentBack(id: string): Promise<number> {
      const rows = await db.select({ event: taskEvents.event }).from(taskEvents).where(and(eq(taskEvents.taskId, id), inArray(sql`${taskEvents.event}->>'type'`, ["reviewed", "went_on"]))).orderBy(desc(taskEvents.seq)).limit(20);
      const mine = rows.map((it) => it.event as TaskEvent);
      const spoke = mine.findIndex((it) => it.type === "went_on");
      return mine.slice(0, spoke < 0 ? mine.length : spoke).filter((it) => it.type === "reviewed" && it.sentBack).length;
    },

    /** Changes by hand, only while the ones they were made to still wait. */
    async edit(id: string, was: string, change: Pick<TaskRow, "diff" | "waiting">): Promise<boolean> {
      const rows = await db
        .update(tasks)
        .set({ ...change, updatedAt: sql`now()` })
        .where(and(eq(tasks.id, id), eq(tasks.state, "needs_you"), eq(tasks.diff, was)))
        .returning({ id: tasks.id });
      return rows.length > 0;
    },

    /** Files the person changed themselves since they last said something. */
    async editedByHand(id: string): Promise<string[]> {
      const rows = await db.select({ event: taskEvents.event }).from(taskEvents).where(and(eq(taskEvents.taskId, id), inArray(sql`${taskEvents.event}->>'type'`, ["edited", "went_on"]))).orderBy(desc(taskEvents.seq)).limit(200);
      const mine = rows.map((it) => it.event as TaskEvent);
      const spoke = mine.findIndex((it) => it.type === "went_on");
      return [...new Set(mine.slice(0, spoke < 0 ? mine.length : spoke).flatMap((it) => (it.type === "edited" ? [it.path] : [])))];
    },

    async append(id: string, event: TaskEvent): Promise<void> {
      const [row] = await db
        .update(tasks)
        .set({ lastSeq: sql`${tasks.lastSeq} + 1` })
        .where(eq(tasks.id, id))
        .returning({ seq: tasks.lastSeq });
      if (row) await db.insert(taskEvents).values({ taskId: id, seq: row.seq, event });
    },

    /** The question the person said yes to, this once, right before the newest run. Null when that isn't why it runs. */
    async lastYes(id: string): Promise<{ id: string; question: string } | null> {
      const rows = await db.select({ seq: taskEvents.seq, event: taskEvents.event }).from(taskEvents).where(and(eq(taskEvents.taskId, id), inArray(sql`${taskEvents.event}->>'type'`, ["needs_input", "answered", "started"]))).orderBy(desc(taskEvents.seq)).limit(3);
      const [began, said, asked] = rows.map((it) => it.event as TaskEvent);
      if (began?.type !== "started" || said?.type !== "answered" || asked?.type !== "needs_input") return null;
      return said.how === "once" || (said.how === "reply" && isPlainYes(said.answer)) ? { id: `${id}:${rows[1]!.seq}`, question: asked.question } : null;
    },

    /** Questions whose wait has run out, for the safe answer. */
    async expiredQuestions(now: Date): Promise<string[]> {
      const rows = await db
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.state, "needs_you"), sql`${tasks.waiting}->>'kind' = 'question'`, lt(sql`(${tasks.waiting}->>'expiresAt')::timestamptz`, now)));
      return rows.map((row) => row.id);
    },

    /** What was left mid-run when the API last stopped. */
    async unfinished(): Promise<{ id: string; state: StoredState }[]> {
      return db
        .select({ id: tasks.id, state: tasks.state })
        .from(tasks)
        .where(inArray(tasks.state, ["queued", "running"]));
    },

    /** Every task that isn't over, whose copy of its repo is still wanted. */
    async open(): Promise<string[]> {
      const rows = await db.select({ id: tasks.id }).from(tasks).where(inArray(tasks.state, ["queued", "running", "paused", "needs_you"]));
      return rows.map((row) => row.id);
    },

    /** Held for a game, oldest first, to go on when it ends. */
    /** D12: tasks that hold a VM, paused ones included, which an update or reload waits for. Every owner's. */
    async holdingVms(): Promise<{ id: string; title: string }[]> {
      return db.select({ id: tasks.id, title: tasks.title }).from(tasks).where(inArray(tasks.state, ["running", "paused"])).orderBy(asc(tasks.createdAt));
    },

    async pausedForGaming(): Promise<string[]> {
      const rows = await db.select({ id: tasks.id }).from(tasks).where(eq(tasks.state, "paused")).orderBy(asc(tasks.updatedAt));
      return rows.map((row) => row.id);
    },

    async allowances(ownerSub: string, projectTag: string | null): Promise<string[]> {
      const rows = await db
        .select({ question: taskAllowances.question })
        .from(taskAllowances)
        .where(and(eq(taskAllowances.ownerSub, ownerSub), eq(taskAllowances.projectTag, projectTag ?? "")))
        .orderBy(asc(taskAllowances.createdAt));
      return rows.map((row) => row.question);
    },

    async allow(ownerSub: string, projectTag: string | null, question: string): Promise<void> {
      await db
        .insert(taskAllowances)
        .values({ ownerSub, projectTag: projectTag ?? "", question })
        .onConflictDoNothing();
    },
  };
}

export type TaskStore = ReturnType<typeof createTaskStore>;
export type { Checkpoint, StoredWaiting };
