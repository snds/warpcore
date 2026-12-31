import { and, asc, desc, eq, gt, gte, inArray, lt, isNotNull, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { expertOf, searchWords, type ChatIntegration, type MessageSource, type CreateSessionRequest, type LineNote, type Message, type QueuedMessage, type SearchResult, type Session, type ThreadLink, type ToolCall, type UpdateSessionRequest } from "@warpcore/contracts";
import { ADDED_MAX, type AddedTool } from "@warpcore/contracts/chat-integration";
import { ASK_FORM_TOOL } from "@warpcore/contracts/ask-form";
import { NEAR_MISS_CALL, type NearMiss, type NearMissAnswer, readNearMiss } from "@warpcore/contracts/near-miss";
import type { IntegrationTalk } from "../integrations/in-chat";
import { OPEN_ASK_STATES } from "@warpcore/contracts/project-asks";
import { questionIn, type AnswerQuestionRequest } from "@warpcore/contracts/question";
import type { Db } from "../db/client";
import { asks, docs, experts, factories, factoryRuns, factoryRunSteps, goalParts, goals, messageSummaries, messages, projectAsks, projects, queuedMessages, replyDrafts, searchVector, sessions, tasks } from "../db/schema";
import type { Lessons } from "../learning/lessons";
import type { Summary } from "./compactor";
import { choicesIn } from "./factories";
import { createProjectStore } from "../projects/store";

/** What the server records for a turn. Only the server fills in model, routing, tokens and cost. */
export type NewMessage = {
  role: Message["role"];
  content: string;
  status?: Message["status"];
  toolCalls?: ToolCall[] | null;
  toolCallId?: string | null;
  alias?: string | null;
  model?: string | null;
  routing?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  costUsd?: string | null;
  sources?: MessageSource[] | null;
  replyToId?: string | null;
  replyExcerpt?: string | null;
  about?: LineNote | null;
  threads?: ThreadLink[] | null;
};

const same = (a: Pick<AddedTool, "kind" | "id">, b: Pick<AddedTool, "kind" | "id">) => a.kind === b.kind && a.id === b.id;

const toSession = (row: typeof sessions.$inferSelect): Session => ({
  id: row.id,
  title: row.title,
  projectTag: row.projectTag,
  projectId: row.projectId,
  kind: row.kind,
  namedBy: row.namedBy,
  movedToId: row.movedToId,
  budgetId: row.budgetId,
  expert: row.expert,
  partition: row.partition,
  lastSeq: row.lastSeq,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  pinnedAt: row.pinnedAt?.toISOString() ?? null,
  archivedAt: row.archivedAt?.toISOString() ?? null,
  replyState: null,
  needsYou: false,
  asking: false,
  checklist: row.checklist ?? null,
  integrations: row.integrations ?? null,
  added: row.added,
  imported: row.importSource ? { source: row.importSource, url: row.importUrl } : null,
  hasBrief: Boolean(row.importBrief),
  repo: row.repoRemote && row.repoBaseRef ? { remote: row.repoRemote, baseRef: row.repoBaseRef } : null,
});

const toMessage = (row: typeof messages.$inferSelect): Message => ({
  id: row.id,
  sessionId: row.sessionId,
  seq: row.seq,
  role: row.role,
  content: row.content,
  status: row.status,
  toolCalls: row.toolCalls,
  toolCallId: row.toolCallId,
  alias: row.alias,
  model: row.model,
  routing: row.routing,
  inputTokens: row.inputTokens,
  outputTokens: row.outputTokens,
  costUsd: row.costUsd,
  sources: row.sources ?? null,
  replyTo: row.replyExcerpt !== null ? { id: row.replyToId, excerpt: row.replyExcerpt } : null,
  about: row.about ?? null,
  threads: row.threads ?? null,
  answered: row.answered ?? null,
  suggestions: row.suggestions ?? null,
  createdAt: row.createdAt.toISOString(),
});

/** As it's kept: `threads` when a project's chat sent it, which a device has no use for while it waits. */
export type Queued = QueuedMessage & { threads?: ThreadLink[] | null };
const toQueued = (row: typeof queuedMessages.$inferSelect): Queued => ({
  ...(row.threads && { threads: row.threads }),
  id: row.id,
  content: row.content,
  alias: row.alias,
  steer: row.steer,
  replyTo: row.replyExcerpt !== null ? { id: row.replyToId, excerpt: row.replyExcerpt } : null,
  createdAt: row.createdAt.toISOString(),
});

/** A chat holds at most this many waiting messages. */
export const QUEUE_LIMIT = 20;

export const SESSION_PAGE = 100;
export const MESSAGE_PAGE = 200;
export const SEARCH_PAGE = 30;
const SNIPPET_BEFORE = 40;
const SNIPPET_AFTER = 100;

/** The part of a message around the first word that matched. */
export function snippetFor(content: string, words: string[]): string {
  const lower = content.toLowerCase();
  const found = words.map((w) => lower.indexOf(w)).filter((i) => i >= 0);
  const at = found.length ? Math.min(...found) : 0;
  const start = Math.max(0, at - SNIPPET_BEFORE);
  const end = at + SNIPPET_AFTER;
  return `${start > 0 ? "…" : ""}${content.slice(start, end).replace(/\s+/g, " ").trim()}${end < content.length ? "…" : ""}`;
}

/**
 * Sessions and messages, always through their owner. Someone else's session looks exactly like one
 * that doesn't exist: every call that takes a session id returns null for both.
 */
export function createSessionStore(db: Db, lessons: Pick<Lessons, "renamed" | "named"> | null = null) {
  const owned = (ownerSub: string, id: string) => and(eq(sessions.id, id), eq(sessions.ownerSub, ownerSub));
  const projectStore = createProjectStore(db);

  return {
    /**
     * Most recently active first, archived ones apart. `failed` here means the newest turn went
     * unanswered or was cut off; only the replies in progress know if one is still coming.
     */
    async list(ownerSub: string, opts: { archived?: boolean } = {}): Promise<Session[]> {
      const rows = await db
        .select({
          session: sessions,
          role: messages.role,
          status: messages.status,
          toolCalls: messages.toolCalls,
          needsYou: sql<boolean>`exists (select 1 from ${tasks} where ${tasks.sessionId} = ${sessions.id} and ${tasks.state} = 'needs_you')`,
          working: sql<boolean>`exists (select 1 from ${tasks} where ${tasks.sessionId} = ${sessions.id} and ${tasks.state} in ('queued', 'running'))`,
          ask: sql<Session["ask"]>`(select ${asks.state} from ${asks} where ${asks.toSessionId} = ${sessions.id} order by ${asks.createdAt} desc limit 1)`,
          // Work asked for in it is its answer, on the way or shown by its card, so the turn isn't left unanswered.
          answeredByWork: sql<boolean>`exists (select 1 from ${tasks} where ${tasks.sessionId} = ${sessions.id} and ${tasks.askedSeq} >= ${sessions.lastSeq})`,
        })
        .from(sessions)
        // Its newest message, not `lastSeq`: a number a turn taken back leaves behind is never used again.
        .leftJoin(messages, and(eq(messages.sessionId, sessions.id), eq(messages.seq, sql`(select max(newest.seq) from ${messages} newest where newest.session_id = ${sessions.id})`)))
        .where(and(eq(sessions.ownerSub, ownerSub), opts.archived ? isNotNull(sessions.archivedAt) : isNull(sessions.archivedAt)))
        .orderBy(desc(sessions.updatedAt), desc(sessions.id))
        .limit(SESSION_PAGE);
      // What each chat asked other projects and hasn't heard back about.
      const out = await db
        .select({ id: projectAsks.id, chat: projectAsks.fromSessionId, project: projects.name, state: projectAsks.state, words: projectAsks.words })
        .from(projectAsks)
        .innerJoin(projects, eq(projects.id, projectAsks.toProjectId))
        .where(and(eq(projectAsks.ownerSub, ownerSub), inArray(projectAsks.state, [...OPEN_ASK_STATES])))
        .orderBy(asc(projectAsks.createdAt));
      const permits = new Map(out.filter((it) => it.state === "draft").reverse().map((it) => [it.chat, { askId: it.id, project: it.project, words: it.words }]));
      // Goals the person hasn't started, and parts they haven't let in.
      const waiting = await db
        .select({ chat: goals.sessionId, goalId: goals.id, title: goals.title, state: goals.state, part: goalParts.id, project: projects.name, words: goalParts.words })
        .from(goals)
        .leftJoin(goalParts, and(eq(goalParts.goalId, goals.id), eq(goalParts.state, "offered")))
        .leftJoin(projects, eq(projects.id, goalParts.projectId))
        .where(and(eq(goals.ownerSub, ownerSub), or(eq(goals.state, "draft"), and(inArray(goals.state, ["working", "done"]), isNotNull(goalParts.id)))))
        .orderBy(desc(goals.createdAt), desc(goalParts.position));
      const goalAsks = new Map(waiting.map((it) => [it.chat, { goalId: it.goalId, title: it.title, part: it.state !== "draft" && it.part ? { id: it.part, project: it.project!, words: it.words! } : null }]));
      // Factories they haven't kept, and steps of a run that are theirs.
      const before = alias(factoryRunSteps, "before");
      const [drafts, steps] = await Promise.all([
        db.select({ chat: factories.sessionId, id: factories.id, factory: factories.name }).from(factories).where(and(eq(factories.ownerSub, ownerSub), eq(factories.state, "draft"))),
        db
          .select({ chat: factoryRuns.sessionId, id: factories.id, factory: factories.name, run: factoryRuns.id, step: factoryRunSteps.id, title: sql<string>`${factoryRunSteps.step}->>'title'`, subject: factoryRuns.subject, state: factoryRunSteps.state, result: factoryRunSteps.result, before: before.result })
          .from(factoryRunSteps)
          .innerJoin(factoryRuns, eq(factoryRuns.id, factoryRunSteps.runId))
          .innerJoin(factories, eq(factories.id, factoryRuns.factoryId))
          .leftJoin(before, and(eq(before.runId, factoryRunSteps.runId), eq(before.position, sql`${factoryRunSteps.position} - 1`)))
          .where(and(eq(factoryRuns.ownerSub, ownerSub), eq(factoryRuns.state, "working"), inArray(factoryRunSteps.state, ["needs_you", "not_passed"])))
          .orderBy(desc(factoryRuns.updatedAt)),
      ]);
      const factoryAsks = new Map<string, NonNullable<Session["factoryAsk"]>>([
        ...drafts.map(({ chat, ...it }) => [chat ?? "", { ...it, run: null }] as const),
        ...steps.map(({ chat, id, factory, run, step, title, subject, state, result, before: made }) => [chat, { id, factory, run: { id: run, step, title, subject, choices: state === "needs_you" ? choicesIn(made) : [], found: state === "needs_you" ? null : (result ?? "") } }] as const),
      ]);
      return rows.map(({ session, role, status, toolCalls, needsYou, working, ask, answeredByWork }) => ({
        ...toSession(session),
        replyState: (role === "user" && !answeredByWork) || status === "interrupted" ? "failed" : null,
        needsYou: Boolean(needsYou),
        working: Boolean(working),
        ask,
        // The newest word is the model's ask form or question: the chat waits on the person (audit G4).
        asking: role === "assistant" && ((toolCalls ?? []).some((call) => call.name === ASK_FORM_TOOL) || questionIn(toolCalls) !== null) || permits.has(session.id) || goalAsks.has(session.id) || factoryAsks.has(session.id),
        permit: permits.get(session.id) ?? null,
        goalAsk: goalAsks.get(session.id) ?? null,
        factoryAsk: factoryAsks.get(session.id) ?? null,
        waitingFor: [...new Set(out.filter((it) => it.chat === session.id && it.state !== "draft").map((it) => it.project))],
        question: role === "assistant" ? questionIn(toolCalls) : null,
      }));
    },

    /** Conversations with these words in their title or a message, newest first, archived ones included. */
    async search(ownerSub: string, text: string): Promise<SearchResult[]> {
      const words = searchWords(text);
      if (words.length === 0) return [];
      // Only letters and numbers get this far. Every word matches as a prefix, for someone still typing.
      const query = sql`to_tsquery('simple', ${words.map((w) => `'${w}':*`).join(" & ")})`;
      const hits = db
        .selectDistinctOn([messages.sessionId], { sessionId: messages.sessionId, content: messages.content })
        .from(messages)
        .where(and(inArray(messages.role, ["user", "assistant"]), sql`${searchVector(messages.content)} @@ ${query}`))
        .orderBy(messages.sessionId, desc(messages.seq))
        .as("hits");
      const rows = await db
        .select({ session: sessions, content: hits.content })
        .from(sessions)
        .leftJoin(hits, eq(hits.sessionId, sessions.id))
        .where(and(eq(sessions.ownerSub, ownerSub), or(isNotNull(hits.sessionId), sql`${searchVector(sessions.title)} @@ ${query}`)))
        .orderBy(desc(sessions.updatedAt), desc(sessions.id))
        .limit(SEARCH_PAGE);
      return rows.map(({ session, content }) => ({ session: toSession(session), snippet: content === null ? null : snippetFor(content, words) }));
    },

    /** Leaves `updatedAt` alone: this isn't anything new being said. */
    async update(ownerSub: string, id: string, change: UpdateSessionRequest): Promise<Session | null> {
      const [before] = await db.select({ projectId: sessions.projectId, title: sessions.title, namedBy: sessions.namedBy, project: sessions.projectTag, integrations: sessions.integrations, added: sessions.added, talk: sessions.integrationTalk }).from(sessions).where(owned(ownerSub, id));
      if (!before) return null;
      if (change.expert && !expertOf(change.expert)) {
        const [own] = await db.select({ id: experts.id }).from(experts).where(and(eq(experts.id, change.expert), eq(experts.ownerSub, ownerSub), isNull(experts.removedAt)));
        if (!own) return null;
      }
      // Where it moves (D17): by id, or by name through its tag (T1.1, A4). Null takes it out of every project.
      let moving = false;
      let project: Awaited<ReturnType<typeof projectStore.ensure>> | null = null;
      if (change.projectId !== undefined) {
        moving = true;
        project = change.projectId ? await projectStore.get(ownerSub, change.projectId) : null;
        if (change.projectId && !project) return null;
      } else if (change.projectTag !== undefined) {
        moving = true;
        const [side] = await db.select({ partition: sessions.partition }).from(sessions).where(owned(ownerSub, id));
        project = change.projectTag ? await projectStore.ensure(ownerSub, change.projectTag, undefined, side?.partition) : null;
      }
      if (moving && (project?.id ?? null) !== before.projectId) {
        // Its tasks and docs follow it, from where they were filed: its old project, or Unsorted if it had none.
        const unsorted = before.projectId === null || project === null ? (await projectStore.unsorted(ownerSub)).id : null;
        const from = before.projectId ?? unsorted!;
        const to = project?.id ?? unsorted!;
        await db.update(tasks).set({ projectId: to }).where(and(eq(tasks.sessionId, id), eq(tasks.ownerSub, ownerSub), eq(tasks.projectId, from)));
        await db.update(docs).set({ projectId: to }).where(and(eq(docs.sessionId, id), eq(docs.ownerSub, ownerSub), eq(docs.projectId, from)));
      }
      const { add, takeOut } = change;
      let integration = change.integration;
      let added = before.added;
      if (takeOut) {
        const it = added.find((one) => same(one, takeOut));
        // What the agent found stays out. Taking out what the person added only undoes that.
        added = it?.by === "agent" ? added.map((one) => (one === it ? { ...one, out: true } : one)) : added.filter((one) => one !== it);
      }
      if (add) {
        added = [...added.filter((one) => !same(one, add)), { ...add, by: "you" as const, out: false }].slice(-ADDED_MAX);
        // One left out before is wanted again.
        if (add.kind === "integration") integration ??= { id: add.id, out: false };
      }
      const [row] = await db
        .update(sessions)
        .set({
          // A person's name always wins (E.1, rule 1): once they name it, Warpcore never renames it.
          ...(change.title !== undefined && { title: change.title, namedBy: "person" as const }),
          ...(moving && { projectTag: project?.name ?? null, projectId: project?.id ?? null }),
          ...(change.repo !== undefined && { repoRemote: change.repo?.remote ?? null, repoBaseRef: change.repo?.baseRef ?? null }),
          ...((add || takeOut) && { added }),
          ...(integration && { integrations: before.integrations?.map((it) => (it.id === integration.id ? { ...it, out: integration.out } : it)) ?? null }),
          // Brought back by hand, it counts again for every phrase.
          ...(integration && !integration.out && before.talk && { integrationTalk: { ...before.talk, setAside: before.talk.setAside.filter(([it]) => it !== integration.id) } }),
          ...(change.budgetId !== undefined && { budgetId: change.budgetId }),
          ...(change.expert !== undefined && { expert: change.expert }),
          ...(change.pinned !== undefined && { pinnedAt: change.pinned ? sql`now()` : null }),
          ...(change.archived !== undefined && { archivedAt: change.archived ? sql`now()` : null }),
        })
        .where(owned(ownerSub, id))
        .returning();
      if (row && change.title && before.namedBy === "auto" && before.title) await lessons?.renamed(ownerSub, id, before.title, change.title, before.project);
      return row ? toSession(row) : null;
    },

    /**
     * Warpcore's own name for a conversation (E.1, rules 2, 3 and 6). Only one nobody has named, or one Warpcore
     * named itself: a person's name is never replaced. True if it was set.
     */
    async autoName(ownerSub: string, id: string, title: string): Promise<boolean> {
      let clean = title.trim().slice(0, 200);
      if (!clean) return false;
      if (lessons) {
        const [chat] = await db.select({ project: sessions.projectTag, namedBy: sessions.namedBy }).from(sessions).where(owned(ownerSub, id));
        if (!chat || chat.namedBy === "person") return false;
        clean = await lessons.named(ownerSub, clean, chat.project);
      }
      const rows = await db
        .update(sessions)
        .set({ title: clean, namedBy: "auto" })
        .where(and(owned(ownerSub, id), or(isNull(sessions.namedBy), eq(sessions.namedBy, "auto"))))
        .returning({ id: sessions.id });
      return rows.length > 0;
    },

    /** D13 (T1.7): the newest summary standing in for the start of a conversation, if any. */
    async latestSummary(sessionId: string): Promise<Summary | null> {
      const [row] = await db
        .select({ throughSeq: messageSummaries.throughSeq, content: messageSummaries.content })
        .from(messageSummaries)
        .where(eq(messageSummaries.sessionId, sessionId))
        .orderBy(desc(messageSummaries.throughSeq))
        .limit(1);
      return row ?? null;
    },

    /** Keeps a summary, unless one already covers as much: two replies racing to write it agree. */
    async saveSummary(sessionId: string, summary: Summary, alias: string): Promise<Summary> {
      const already = await this.latestSummary(sessionId);
      if (already && already.throughSeq >= summary.throughSeq) return already;
      await db.insert(messageSummaries).values({ sessionId, throughSeq: summary.throughSeq, content: summary.content, alias });
      return summary;
    },

    /**
     * D13's status block (T1.7): this conversation's tasks, if any changed since `since`. Built here with no model,
     * the same facts the Board shows. Null when nothing changed, to save tokens (Q4).
     */
    async taskStatus(ownerSub: string, sessionId: string, since: Date | null): Promise<string | null> {
      const rows = await db
        .select({ title: tasks.title, state: tasks.state, outcome: tasks.outcome, stepsDone: tasks.stepsDone, plan: tasks.plan, updatedAt: tasks.updatedAt })
        .from(tasks)
        .where(and(eq(tasks.sessionId, sessionId), eq(tasks.ownerSub, ownerSub)));
      if (rows.length === 0 || (since && !rows.some((r) => r.updatedAt > since))) return null;
      const running = rows.filter((r) => r.state === "running" || r.state === "queued");
      const waiting = rows.filter((r) => r.state === "needs_you");
      const planned = rows.filter((r) => r.state === "planned");
      const finished = rows.filter((r) => ["done", "failed", "stopped"].includes(r.state) && (!since || r.updatedAt > since));
      const line = (r: (typeof rows)[number]) => `- ${r.title}${r.outcome ? `: ${r.outcome.replace(/\s+/g, " ").slice(0, 160)}` : ""}`;
      const parts = [
        running.length ? `Running:\n${running.map((r) => `- ${r.title} (step ${Math.min(r.stepsDone + 1, r.plan.length)} of ${r.plan.length})`).join("\n")}` : "",
        finished.length ? `Finished since the last turn:\n${finished.map(line).join("\n")}` : "",
        waiting.length ? `Waiting on the person:\n${waiting.map((r) => `- ${r.title}`).join("\n")}` : "",
        planned.length ? `Planned, waiting for Start:\n${planned.map((r) => `- ${r.title}`).join("\n")}` : "",
      ].filter(Boolean);
      return parts.length ? parts.join("\n\n") : null;
    },

    /** A project's instructions (Project Settings), as the person wrote them; null when it has none or isn't theirs. */
    /** An imported chat's resume brief (decision 20), or null. */
    async importBrief(ownerSub: string, sessionId: string): Promise<string | null> {
      const [row] = await db.select({ brief: sessions.importBrief }).from(sessions).where(owned(ownerSub, sessionId));
      return row?.brief?.trim() ? row.brief : null;
    },

    /**
     * Start again from the brief (decision 20): a new chat in the same project that holds only the brief, so its
     * first reply starts from where the imported chat stood, without its whole history. Null: no such chat or brief.
     */
    async restartFromBrief(ownerSub: string, sessionId: string): Promise<Session | null> {
      const [row] = await db.select().from(sessions).where(owned(ownerSub, sessionId));
      if (!row?.importBrief) return null;
      const [made] = await db
        .insert(sessions)
        .values({ ownerSub, title: row.title, namedBy: row.title ? "person" : null, projectId: row.projectId, projectTag: row.projectTag, partition: row.partition, importBrief: row.importBrief })
        .returning();
      return toSession(made!);
    },

    async projectInstructions(ownerSub: string, projectId: string): Promise<string | null> {
      const [row] = await db.select({ instructions: projects.instructions }).from(projects).where(and(eq(projects.ownerSub, ownerSub), eq(projects.id, projectId)));
      return row?.instructions.trim() ? row.instructions.trim() : null;
    },

    /** Gone for good, with its messages. Its tasks and docs stay, in their project (D17). */
    async remove(ownerSub: string, id: string): Promise<boolean> {
      const rows = await db.delete(sessions).where(owned(ownerSub, id)).returning({ id: sessions.id });
      return rows.length > 0;
    },

    async create(ownerSub: string, input: CreateSessionRequest): Promise<Session> {
      // A new project takes the chat's side of the privacy line (B.3).
      const project = input.projectTag ? await projectStore.ensure(ownerSub, input.projectTag, undefined, input.partition) : null;
      const [row] = await db
        .insert(sessions)
        .values({ ownerSub, title: input.title ?? null, namedBy: input.title ? "person" : null, projectTag: project?.name ?? null, projectId: project?.id ?? null, partition: input.partition, repoRemote: input.repo?.remote ?? null, repoBaseRef: input.repo?.baseRef ?? null })
        .returning();
      return toSession(row!);
    },

    async get(ownerSub: string, id: string): Promise<Session | null> {
      const [row] = await db.select().from(sessions).where(owned(ownerSub, id));
      return row ? toSession(row) : null;
    },

    /** The session's messages after `after`, oldest first; `null` if it isn't the owner's. */
    async messages(ownerSub: string, sessionId: string, opts: { after?: number; before?: number; limit?: number } = {}): Promise<Message[] | null> {
      if (!(await this.get(ownerSub, sessionId))) return null;
      if (opts.before !== undefined) {
        const older = await db
          .select()
          .from(messages)
          .where(and(eq(messages.sessionId, sessionId), lt(messages.seq, opts.before), gt(messages.seq, opts.after ?? 0)))
          .orderBy(desc(messages.seq))
          .limit(opts.limit ?? MESSAGE_PAGE);
        return older.reverse().map(toMessage);
      }
      const rows = await db
        .select()
        .from(messages)
        .where(and(eq(messages.sessionId, sessionId), gt(messages.seq, opts.after ?? 0)))
        .orderBy(asc(messages.seq))
        .limit(opts.limit ?? MESSAGE_PAGE);
      return rows.map(toMessage);
    },

    /**
     * Takes back the newest person's message and everything after it, its reply included, so it can be
     * edited and sent again. `seq` keeps counting up, so no device mistakes a new message for one it saw.
     * Returns what was taken back, or `null` if the session isn't the owner's or has nothing to take.
     */
    async removeLastTurn(ownerSub: string, sessionId: string): Promise<Message | null> {
      return db.transaction(async (tx) => {
        // Locks the session's row, so a message can't be added halfway through.
        const [session] = await tx.update(sessions).set({ updatedAt: sql`now()` }).where(owned(ownerSub, sessionId)).returning({ id: sessions.id });
        if (!session) return null;
        const [last] = await tx
          .select()
          .from(messages)
          .where(and(eq(messages.sessionId, sessionId), eq(messages.role, "user")))
          .orderBy(desc(messages.seq))
          .limit(1);
        if (!last) return null;
        await tx.delete(messages).where(and(eq(messages.sessionId, sessionId), gte(messages.seq, last.seq)));
        return toMessage(last);
      });
    },

    /**
     * The person's answer to the question the chat waits on, as their message. Null: it isn't theirs. `"gone"`: it was
     * answered already, here or on another device, or the talk has moved on, so nothing is written.
     */
    async answer(ownerSub: string, sessionId: string, given: AnswerQuestionRequest, alias: string | null): Promise<Message | null | "gone"> {
      return db.transaction(async (tx) => {
        const [session] = await tx.select({ seq: sessions.lastSeq }).from(sessions).where(owned(ownerSub, sessionId)).for("update");
        if (!session) return null;
        const [newest] = await tx.select().from(messages).where(eq(messages.sessionId, sessionId)).orderBy(desc(messages.seq)).limit(1);
        const asked = newest?.role === "assistant" ? questionIn(newest.toolCalls) : null;
        if (!asked || asked.callId !== given.callId || ("choice" in given && !asked.choices.some((it) => it.label === given.choice))) return "gone";
        const [row] = await tx
          .insert(messages)
          .values({ sessionId, seq: session.seq + 1, role: "user", content: "choice" in given ? given.choice : given.words, alias, answered: { callId: asked.callId, question: asked.question, how: "choice" in given ? "chose" : "said" } })
          .returning();
        await tx.update(sessions).set({ lastSeq: session.seq + 1, updatedAt: sql`now()`, archivedAt: null }).where(eq(sessions.id, sessionId));
        return toMessage(row!);
      });
    },

    /** The question a chat waits on, if that's its newest word. */
    async questionOf(sessionId: string) {
      const [newest] = await db.select({ role: messages.role, toolCalls: messages.toolCalls }).from(messages).where(eq(messages.sessionId, sessionId)).orderBy(desc(messages.seq)).limit(1);
      return newest?.role === "assistant" ? questionIn(newest.toolCalls) : null;
    },

    /** The alias a chat last used. */
    async lastAlias(sessionId: string): Promise<string | null> {
      const [row] = await db.select({ alias: messages.alias }).from(messages).where(and(eq(messages.sessionId, sessionId), isNotNull(messages.alias))).orderBy(desc(messages.seq)).limit(1);
      return row?.alias ?? null;
    },

    /** The chat's queue, in the order it runs: steered first, then oldest first. `null` if it isn't the owner's. */
    async queue(ownerSub: string, sessionId: string): Promise<QueuedMessage[] | null> {
      if (!(await this.get(ownerSub, sessionId))) return null;
      const rows = await db.select().from(queuedMessages).where(eq(queuedMessages.sessionId, sessionId)).orderBy(desc(queuedMessages.steer), asc(queuedMessages.createdAt));
      return rows.map(toQueued);
    },

    /** Adds to the queue. `"full"` past QUEUE_LIMIT. */
    async enqueue(ownerSub: string, sessionId: string, item: { content: string; alias: string; steer?: boolean; replyTo?: { id: string | null; excerpt: string }; threads?: ThreadLink[] }): Promise<QueuedMessage[] | null | "full"> {
      const now = await this.queue(ownerSub, sessionId);
      if (!now) return null;
      if (now.length >= QUEUE_LIMIT) return "full";
      await db.insert(queuedMessages).values({ sessionId, content: item.content, alias: item.alias, steer: item.steer ?? false, replyToId: item.replyTo?.id ?? null, replyExcerpt: item.replyTo?.excerpt ?? null, threads: item.threads ?? null });
      return this.queue(ownerSub, sessionId);
    },

    async dequeue(ownerSub: string, sessionId: string, id: string): Promise<QueuedMessage[] | null> {
      if (!(await this.get(ownerSub, sessionId))) return null;
      await db.delete(queuedMessages).where(and(eq(queuedMessages.sessionId, sessionId), eq(queuedMessages.id, id)));
      return this.queue(ownerSub, sessionId);
    },

    /** Send now: the message goes first, and a reply between steps reads it at once. */
    async steerQueued(ownerSub: string, sessionId: string, id: string): Promise<QueuedMessage[] | null> {
      if (!(await this.get(ownerSub, sessionId))) return null;
      await db.update(queuedMessages).set({ steer: true }).where(and(eq(queuedMessages.sessionId, sessionId), eq(queuedMessages.id, id)));
      return this.queue(ownerSub, sessionId);
    },

    /** Takes queued messages out to send: the first one, or with `steeredOnly` every steered one. */
    async takeQueued(sessionId: string, opts: { steeredOnly?: boolean } = {}): Promise<Queued[]> {
      return db.transaction(async (tx) => {
        const rows = await tx
          .select()
          .from(queuedMessages)
          .where(opts.steeredOnly ? and(eq(queuedMessages.sessionId, sessionId), eq(queuedMessages.steer, true)) : eq(queuedMessages.sessionId, sessionId))
          .orderBy(desc(queuedMessages.steer), asc(queuedMessages.createdAt))
          .limit(opts.steeredOnly ? QUEUE_LIMIT : 1)
          .for("update", { skipLocked: true });
        if (rows.length) await tx.delete(queuedMessages).where(inArray(queuedMessages.id, rows.map((r) => r.id)));
        return rows.map(toQueued);
      });
    },

    /** pi-desktop's agent checklist: the chat model's plan, replaced whole each time it's updated. */
    async setChecklist(ownerSub: string, sessionId: string, items: { text: string; done: boolean }[] | null): Promise<boolean> {
      const rows = await db.update(sessions).set({ checklist: items }).where(owned(ownerSub, sessionId)).returning({ id: sessions.id });
      return rows.length > 0;
    },

    /** An integration a reply just used joins the chat's list; naming one that was left out brings it back. */
    async usedIntegrations(ownerSub: string, sessionId: string, used: ChatIntegration[]): Promise<ChatIntegration[] | null> {
      const [row] = await db.select({ list: sessions.integrations }).from(sessions).where(owned(ownerSub, sessionId));
      if (!row) return null;
      const had = row.list ?? [];
      const list = [...had.map((it) => used.find((u) => u.id === it.id) ?? it), ...used.filter((u) => !had.some((it) => it.id === u.id))];
      await db.update(sessions).set({ integrations: list }).where(owned(ownerSub, sessionId));
      return list;
    },

    /** A skill the agent opened joins the chat's list, unless the person put it there or took it out. Null: nothing changed. */
    async foundSkill(ownerSub: string, sessionId: string, name: string): Promise<AddedTool[] | null> {
      const [row] = await db.select({ added: sessions.added, projectId: sessions.projectId }).from(sessions).where(owned(ownerSub, sessionId));
      if (!row || row.added.length >= ADDED_MAX || row.added.some((it) => same(it, { kind: "skill", id: name }))) return null;
      const added: AddedTool[] = [...row.added, { kind: "skill", id: name, name, by: "agent", out: false }];
      await db.update(sessions).set({ added }).where(owned(ownerSub, sessionId));
      return added;
    },

    async integrationTalk(sessionId: string): Promise<IntegrationTalk | null> {
      const [row] = await db.select({ talk: sessions.integrationTalk }).from(sessions).where(eq(sessions.id, sessionId));
      return row?.talk ?? null;
    },

    async setIntegrationTalk(sessionId: string, integrationTalk: IntegrationTalk): Promise<void> {
      await db.update(sessions).set({ integrationTalk }).where(eq(sessions.id, sessionId));
    },

    /** The question whether a term meant an integration, by its call, in a chat of theirs. */
    async nearMissOf(ownerSub: string, sessionId: string, callId: string): Promise<{ messageId: string; near: NearMiss } | null> {
      const [row] = await db
        .select({ id: messages.id, toolCalls: messages.toolCalls })
        .from(messages)
        .innerJoin(sessions, eq(sessions.id, messages.sessionId))
        .where(and(owned(ownerSub, sessionId), sql`${messages.toolCalls} @> ${JSON.stringify([{ id: callId, name: NEAR_MISS_CALL }])}::jsonb`));
      const call = row?.toolCalls?.find((it) => it.id === callId);
      const near = call && readNearMiss(call);
      return near ? { messageId: row!.id, near } : null;
    },

    /** Keeps the answer with the question. `"gone"`: it was answered meanwhile. */
    async answerNearMiss(sessionId: string, messageId: string, callId: string, answer: NearMissAnswer): Promise<Message | null | "gone"> {
      return db.transaction(async (tx) => {
        const here = and(eq(messages.sessionId, sessionId), eq(messages.id, messageId));
        const [row] = await tx.select({ toolCalls: messages.toolCalls }).from(messages).where(here).for("update");
        const call = row?.toolCalls?.find((it) => it.id === callId);
        const near = call && readNearMiss(call);
        if (!near) return null;
        if (near.answer) return "gone";
        const toolCalls = row!.toolCalls!.map((it) => (it === call ? { ...it, arguments: JSON.stringify({ ...near, answer }) } : it));
        const [fresh] = await tx.update(messages).set({ toolCalls }).where(here).returning();
        return fresh ? toMessage(fresh) : null;
      });
    },

    /** Suggested next steps, kept on the reply they follow. */
    async setSuggestions(sessionId: string, messageId: string, suggestions: string[]): Promise<void> {
      await db.update(messages).set({ suggestions }).where(and(eq(messages.sessionId, sessionId), eq(messages.id, messageId)));
    },

    /** A message's suggested next steps; `null` when the message isn't in this chat. */
    async suggestionsOf(sessionId: string, messageId: string): Promise<string[] | null> {
      const [row] = await db.select({ suggestions: messages.suggestions }).from(messages).where(and(eq(messages.sessionId, sessionId), eq(messages.id, messageId)));
      return row ? (row.suggestions ?? []) : null;
    },

    /** A message the person may quote, by id, within this chat: its id if so. */
    async messageIn(sessionId: string, messageId: string): Promise<string | null> {
      const [row] = await db.select({ id: messages.id }).from(messages).where(and(eq(messages.sessionId, sessionId), eq(messages.id, messageId)));
      return row?.id ?? null;
    },

    /**
     * Adds a turn. Incrementing `last_seq` locks the session's row until the insert commits, so two
     * devices writing at once get consecutive numbers rather than a collision.
     */
    /** Pick 6: a streaming reply's words so far. */
    async saveDraft(draft: { replyId: string; sessionId: string; ownerSub: string; alias: string; model: string | null; routing: string | null; content: string }): Promise<void> {
      await db
        .insert(replyDrafts)
        .values(draft)
        .onConflictDoUpdate({ target: replyDrafts.replyId, set: { content: draft.content, model: draft.model, routing: draft.routing, updatedAt: sql`now()` } });
    },

    async dropDraft(replyId: string): Promise<void> {
      await db.delete(replyDrafts).where(eq(replyDrafts.replyId, replyId));
    },

    /**
     * At start-up: every draft left is a reply a restart cut off. Each with words becomes an interrupted message, so
     * the person sees what was written and can Continue it. Returns how many were kept.
     */
    async recoverDrafts(): Promise<number> {
      const left = await db.select().from(replyDrafts);
      let kept = 0;
      for (const draft of left) {
        if (draft.content.trim()) {
          const saved = await this.append(draft.ownerSub, draft.sessionId, { role: "assistant", content: draft.content, status: "interrupted", alias: draft.alias, model: draft.model, routing: draft.routing }).catch(() => null);
          if (saved) kept++;
        }
        await db.delete(replyDrafts).where(eq(replyDrafts.replyId, draft.replyId));
      }
      return kept;
    },

    async append(ownerSub: string, sessionId: string, message: NewMessage): Promise<Message | null> {
      return db.transaction(async (tx) => {
        const [session] = await tx
          .update(sessions)
          // Writing in an archived conversation brings it back.
          .set({ lastSeq: sql`${sessions.lastSeq} + 1`, updatedAt: sql`now()`, ...(message.role === "user" && { archivedAt: null }) })
          .where(owned(ownerSub, sessionId))
          .returning({ seq: sessions.lastSeq });
        if (!session) return null;
        const [row] = await tx
          .insert(messages)
          .values({ ...message, sessionId, seq: session.seq })
          .returning();
        return toMessage(row!);
      });
    },
  };
}

export type SessionStore = ReturnType<typeof createSessionStore>;
