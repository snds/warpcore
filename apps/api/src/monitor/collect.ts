import { and, asc, desc, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import { APPROVAL_RECORD, type ApprovalRecord, type MonitorEvent, type SessionTrace, type TaskFacts, type WorkScope, workScope } from "@warpcore/monitor";
import type { Db } from "../db/client";
import { messages, sessions, taskEvents, tasks } from "../db/schema";

/** The newest this many of a session's turns and of each task's events. Enough to see a loop, not a whole archive. */
const MESSAGE_LIMIT = 2_000;
const EVENT_LIMIT = 5_000;

type StoredEvent = { type: string; [key: string]: unknown };
const str = (value: unknown) => (typeof value === "string" ? value : "");
const num = (value: unknown) => (typeof value === "number" ? value : 0);

/** One stored task event as the monitor reads it. Lifecycle-only events it has no rule for are left out. */
function fromTaskEvent(taskId: string, seq: number, at: Date, event: StoredEvent): MonitorEvent | null {
  const base = { ref: `t:${taskId}:${seq}`, at: at.toISOString(), taskId };
  switch (event.type) {
    case "step_started":
      return { ...base, kind: "step_started", step: num(event.step), title: str(event.title) };
    case "step_done":
      return { ...base, kind: "step_done", step: num(event.step) };
    case "command_output":
      return { ...base, kind: "command", step: num(event.step), stream: event.stream === "stderr" ? "stderr" : "stdout", text: str(event.text) };
    case "file_changed":
      return { ...base, kind: "file_changed", path: str(event.path) };
    case "failed":
      return { ...base, kind: "task_failed", message: str(event.message) };
    case "needs_input":
      return { ...base, kind: "question", question: str(event.question) };
    case "answered":
      return { ...base, kind: "answered", how: str(event.how) };
    case "stopped":
      return { ...base, kind: "stopped" };
    case "note":
      return { ...base, kind: "note", text: str(event.message) };
    default:
      return null;
  }
}

/**
 * Reads sessions for the monitor, from Warpcore's own tables: the runner's task events (runner, agent
 * tool calls and git changes) and each turn's gateway routing and cost. Personal partition only: every
 * query here filters on it, and the classifier checks again.
 */
export function createCollector(db: Db) {
  const personal = eq(sessions.partition, "personal");

  return {
    /** Personal sessions where something happened in [from, to), with their owners. */
    async active(from: Date, to: Date): Promise<{ sessionId: string; ownerSub: string }[]> {
      const touchedTask = sql`exists (select 1 from ${tasks} where ${tasks.sessionId} = ${sessions.id} and ${tasks.updatedAt} >= ${from.toISOString()} and ${tasks.updatedAt} < ${to.toISOString()})`;
      const rows = await db
        .select({ sessionId: sessions.id, ownerSub: sessions.ownerSub })
        .from(sessions)
        .where(and(personal, or(and(gte(sessions.updatedAt, from), lt(sessions.updatedAt, to)), touchedTask)));
      return rows;
    },

    /** Null for a session that isn't there or isn't personal: the two look the same from here. */
    async trace(sessionId: string, readAt: Date): Promise<SessionTrace | null> {
      const [session] = await db.select().from(sessions).where(and(eq(sessions.id, sessionId), personal));
      if (!session) return null;
      const taskRows = await db.select().from(tasks).where(eq(tasks.sessionId, sessionId)).orderBy(asc(tasks.createdAt));
      return readTrace(db, session, taskRows, readAt, false);
    },
  };
}

export type Collector = ReturnType<typeof createCollector>;

type SessionRow = typeof sessions.$inferSelect;
type TaskRow = typeof tasks.$inferSelect;

/**
 * One session's trace. With `metadataOnly`, no text is read at all: the queries select kinds, steps,
 * times, routing and cost, never message content, tool arguments or log text, so an unapproved work
 * session's words never leave the database.
 */
async function readTrace(db: Db, session: SessionRow, taskRows: TaskRow[], readAt: Date, metadataOnly: boolean): Promise<SessionTrace> {
  const sessionId = session.id;
  const facts: TaskFacts[] = taskRows.map((t) => ({
    id: t.id,
    state: t.state,
    // A repo names a project, not its content; the approval record matches on it.
    repoRemote: t.repoRemote,
    alias: t.alias,
    planSteps: t.plan.length,
    stepsDone: t.stepsDone,
    openStep: t.openStep,
    spendCapUsd: Number(t.spendCapUsd),
    spentUsd: t.spentUsd === null ? null : Number(t.spentUsd),
    updatedAt: t.updatedAt.toISOString(),
  }));

  const timed: { at: number; order: number; event: MonitorEvent }[] = [];
  let order = 0;
  const ids = taskRows.map((t) => t.id);
  if (ids.length) {
    if (metadataOnly) {
      const rows = await db
        .select({ taskId: taskEvents.taskId, seq: taskEvents.seq, createdAt: taskEvents.createdAt, type: sql<string>`${taskEvents.event}->>'type'`, step: sql<number | null>`(${taskEvents.event}->>'step')::int`, stream: sql<string | null>`${taskEvents.event}->>'stream'` })
        .from(taskEvents)
        .where(inArray(taskEvents.taskId, ids))
        .orderBy(desc(taskEvents.createdAt), desc(taskEvents.seq))
        .limit(EVENT_LIMIT * ids.length);
      for (const row of rows.reverse()) {
        const event = fromTaskEvent(row.taskId, row.seq, row.createdAt, { type: row.type, step: row.step ?? 0, stream: row.stream ?? "stdout" });
        if (event) timed.push({ at: row.createdAt.getTime(), order: order++, event });
      }
    } else {
      const rows = await db.select().from(taskEvents).where(inArray(taskEvents.taskId, ids)).orderBy(desc(taskEvents.createdAt), desc(taskEvents.seq)).limit(EVENT_LIMIT * ids.length);
      for (const row of rows.reverse()) {
        const event = fromTaskEvent(row.taskId, row.seq, row.createdAt, row.event as StoredEvent);
        if (event) timed.push({ at: row.createdAt.getTime(), order: order++, event });
      }
    }
  }

  if (metadataOnly) {
    const turns = await db
      .select({ seq: messages.seq, role: messages.role, status: messages.status, alias: messages.alias, model: messages.model, routing: messages.routing, costUsd: messages.costUsd, createdAt: messages.createdAt })
      .from(messages)
      .where(eq(messages.sessionId, sessionId))
      .orderBy(desc(messages.seq))
      .limit(MESSAGE_LIMIT);
    for (const m of turns.reverse()) {
      timed.push({ at: m.createdAt.getTime(), order: order++, event: { ref: `m:${m.seq}`, at: m.createdAt.toISOString(), taskId: null, kind: "message", role: m.role, text: "", status: m.status, alias: m.alias, model: m.model, routing: m.routing, costUsd: m.costUsd === null ? null : Number(m.costUsd) } });
    }
  } else {
    const turns = await db.select().from(messages).where(eq(messages.sessionId, sessionId)).orderBy(desc(messages.seq)).limit(MESSAGE_LIMIT);
    for (const m of turns.reverse()) {
      const at = m.createdAt.toISOString();
      timed.push({
        at: m.createdAt.getTime(),
        order: order++,
        event: { ref: `m:${m.seq}`, at, taskId: null, kind: "message", role: m.role, text: m.content, status: m.status, alias: m.alias, model: m.model, routing: m.routing, costUsd: m.costUsd === null ? null : Number(m.costUsd) },
      });
      for (const call of m.toolCalls ?? []) timed.push({ at: m.createdAt.getTime(), order: order++, event: { ref: `m:${m.seq}`, at, taskId: null, kind: "tool_call", name: call.name, args: call.arguments } });
    }
  }
  timed.sort((a, b) => a.at - b.at || a.order - b.order);

  return {
    sessionId,
    ownerSub: session.ownerSub,
    partition: session.partition,
    projectTag: session.projectTag,
    // A work session's title is its own words, so it's read only under full review.
    title: metadataOnly ? null : session.title,
    tasks: facts,
    events: timed.map((t) => t.event),
    readAt: readAt.toISOString(),
    ...(metadataOnly ? { metadataOnly: true } : {}),
  };
}

/**
 * M4: reads work sessions, under the approval record. The scope is decided first, from the project tag
 * and the tasks' repos only; then the session is read in full if approved, or as metadata only.
 */
export function createWorkCollector(db: Db, record: ApprovalRecord = APPROVAL_RECORD) {
  const work = eq(sessions.partition, "work");
  return {
    async active(from: Date, to: Date): Promise<{ sessionId: string; ownerSub: string }[]> {
      const touchedTask = sql`exists (select 1 from ${tasks} where ${tasks.sessionId} = ${sessions.id} and ${tasks.updatedAt} >= ${from.toISOString()} and ${tasks.updatedAt} < ${to.toISOString()})`;
      return db
        .select({ sessionId: sessions.id, ownerSub: sessions.ownerSub })
        .from(sessions)
        .where(and(work, or(and(gte(sessions.updatedAt, from), lt(sessions.updatedAt, to)), touchedTask)));
    },

    /** The trace and the scope it was read under. Null for a session that isn't there or isn't work. */
    async trace(sessionId: string, readAt: Date): Promise<{ trace: SessionTrace; scope: WorkScope } | null> {
      const [session] = await db.select().from(sessions).where(and(eq(sessions.id, sessionId), work));
      if (!session) return null;
      const taskRows = await db.select().from(tasks).where(eq(tasks.sessionId, sessionId)).orderBy(asc(tasks.createdAt));
      const scope = workScope({ projectTag: session.projectTag, repos: taskRows.flatMap((t) => (t.repoRemote ? [t.repoRemote] : [])) }, record);
      return { trace: await readTrace(db, session, taskRows, readAt, scope.review !== "full"), scope };
    },
  };
}

export type WorkCollector = ReturnType<typeof createWorkCollector>;
