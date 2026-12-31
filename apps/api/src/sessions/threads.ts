import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { DEFAULT_TASK_ALIAS, TaskRepo, type Identity, type Message, type Session, type ThreadLink } from "@warpcore/contracts";
import { z } from "zod";
import type { Db } from "../db/client";
import { asks, experts as ownTable, messages, projects, sessions, tasks, type AskState } from "../db/schema";
import { QUOTED_SOURCES, quoteData } from "../prompt/quote";
import { createFactories, stepToCome } from "./factories";
import { createGoals, partToCome, type OwnThreads } from "./goals";
import { createProjectAsks } from "./project-asks";
import { EXPERT_ARG, expertCalled, expertName, expertRule } from "./experts";
import { createExpertSkills, type Opened, type WorkspaceSkills } from "./expert-skills";
import { createSkillMaking, OFFER_RULE } from "./making-skills";
import { createOwnExperts } from "./own-experts";
import type { MadeCall } from "./compactor";
import type { ChatTool } from "./replies";
import type { SessionStore } from "./store";

/**
 * How a project's own chat and its threads work together (coordination canvas, approved by Sean 2026-12-27). The
 * project's chat opens a thread for each job and is told when one stops: finished, stuck, or failed. A thread does one
 * job and never opens others, so nothing here can go round in circles by itself.
 */

/** At most this many threads at work for one project's chat. */
export const MAX_WORKING = 8;
/** At most this much asked of threads since the person last said something: past it, the chat checks with them first. */
export const MAX_UNASKED = 12;
/** Threads the project's chat is told about, newest first. */
const LISTED = 30;
const WORDS_CHARS = 8_000;
const TITLE_CHARS = 80;

export const PROJECT_CHAT_RULE = [
  "This chat runs one of the person's projects. Answer here what can be answered at once.",
  "Work that takes longer, or that changes files, goes to a thread: use start_thread once for each separate job, or send_to_thread when a thread already has that job.",
  "Each thread has one expert in charge, so split work by who does it best: a screen that needs designing and then building is two jobs. When one job needs what another makes, start it once that has come back.",
  "A thread knows only what you write to it, so give it everything it needs, in the person's own words where they matter.",
  "You're told when a thread stops, so don't wait for one or promise to check on it.",
  "After starting work, say so in one short sentence. The person sees the threads under your message, so don't list them.",
].join(" ");

export const REPORT_RULE = [
  "One or more threads have stopped since you last spoke. What each said last is quoted at the end. Tell the person what came of it, in as few words as it takes.",
  "Say plainly when something failed or needs them. Say that something works only if the thread checked that it does.",
  "A thread's question is the person's to answer: pass it on, and never answer it yourself.",
  "If the person asked for a next step that was waiting on this, start it now. Start nothing they haven't asked for.",
].join(" ");

/** A thread that has stopped, as its project's chat is told of it. */
export type Report = { askId: string; threadId: string; title: string; state: Exclude<AskState, "working">; words: string | null; /** What it asks the person, with choices to press, which shows under what the chat says of it. */ question: string | null; /** What another project asked that it was working on. */ forAsk?: string | null; /** An expert a chat added, when this was its first job. */ firstOf?: string | null };
export type Over = { state: Exclude<AskState, "working">; words: string | null };

/** What the tools need from the replies, which are made after them. */
export type Starter = {
  /** Answers the thread's newest message. A string says why it can't. */
  start: (ownerSub: string, threadId: string, alias: string, identity: Identity | null) => Promise<string | null>;
  busy: (ownerSub: string, threadId: string) => boolean;
  knows: (alias: string) => boolean;
  /** Something was queued just as the chat went quiet: it goes now. */
  drain: (ownerSub: string, chatId: string) => void;
  /** Stops the reply on another project's ask, and whatever these threads are saying. */
  stop: (ownerSub: string, askId: string | null, threadIds: string[]) => Promise<void>;
};

const StartArgs = z.object({ title: z.string().trim().min(1).max(500), instructions: z.string().trim().min(1).max(100_000), expert: z.string().trim().max(100).nullish(), field: z.string().trim().max(60).nullish(), repo: z.string().trim().max(2048).nullish() });
const SendArgs = z.object({ thread: z.string().trim().uuid(), message: z.string().trim().min(1).max(100_000) });

/** Replies whose calls go back in the prompt: enough to show how work is given, without saying all of it twice. */
const CALLS_SHOWN = 4;

const UNTITLED = "Untitled chat";
const titleOf = (title: string | null) => title?.trim() || UNTITLED;
const refused = (reason: string) => JSON.stringify({ done: false, reason });
const parsed = <T>(shape: z.ZodType<T>, text: string): T | null => {
  try {
    return shape.safeParse(JSON.parse(text || "{}")).data ?? null;
  } catch {
    return null;
  }
};

const ENDED: Record<Exclude<AskState, "working">, string> = { done: "Finished its turn", needs_you: "Waiting for the person", failed: "Couldn't finish", stopped: "Stopped by the person" };

/** The threads' own words, for when no model can put them better. */
export function plainReport(reports: Report[]): string {
  return reports
    .map(({ title, state, words, question }) => {
      const said = words?.trim() || (question && "It has a question.") || (state === "failed" ? "It couldn't finish." : state === "needs_you" ? "It needs you." : "Done.");
      return reports.length === 1 ? said : `**${title}**\n\n${said}`;
    })
    .join("\n\n");
}

/** What the project's chat is given to tell the person about. Quoted: a thread's words are a model's. */
export const reportsText = (reports: Report[]): string =>
  reports.map((it) => quoteData(`${QUOTED_SOURCES.thread} ${it.title}`, `${ENDED[it.state]}.\nThread id: ${it.threadId}\n\n${it.words?.trim() || "It said nothing."}${it.question ? `\n\nIt asks: ${it.question}\nThe person sees this question and its choices under your message, so don't repeat it.` : ""}`)).join("\n\n");

/** Said last, or a small model tells what came back and stops there. Null: nobody's first job is among these. */
export const firstJobRule = (reports: Report[]): string | null => {
  const names = [...new Set(reports.filter((it) => it.state === "done").flatMap((it) => it.firstOf ?? []))];
  return names.length ? `Begin with what the ${names.join(" and ")} expert's thread came to. It was that expert's first job, so then ask the person to look it over, and start nothing that builds on it until they have.` : null;
};

export const linksOf = (reports: Report[]): ThreadLink[] => reports.map(({ threadId, title }) => ({ id: threadId, way: "from", title }));

/** `chatOf`: a project's own chat, made if it has none yet. */
export function createThreads(db: Db, store: SessionStore, chatOf: (ownerSub: string, projectId: string) => Promise<string | null> = async () => null, workspace: WorkspaceSkills | null = null) {
  const between = createProjectAsks(db, store, chatOf);
  const experts = createOwnExperts(db);
  const lastSpoke = async (chatId: string) => (await db.select({ at: messages.createdAt }).from(messages).where(and(eq(messages.sessionId, chatId), eq(messages.role, "user"))).orderBy(desc(messages.createdAt)).limit(1))[0]?.at ?? new Date(0);
  const skills = workspace && createExpertSkills(workspace, experts, lastSpoke, async (ownerSub, id) => (await projectOf(ownerSub, id))?.skills ?? []);
  let starter: Starter | null = null;

  const projectOf = async (ownerSub: string, id: string | null) => (id ? (await db.select().from(projects).where(and(eq(projects.id, id), eq(projects.ownerSub, ownerSub))))[0] : undefined);

  /** Why the project's chat can't ask for more right now, or null. */
  async function full(chatId: string): Promise<string | null> {
    const [counts] = await db
      .select({
        working: sql<number>`count(distinct ${asks.toSessionId}) filter (where ${asks.state} = 'working')`.mapWith(Number),
        unasked: sql<number>`count(*) filter (where ${asks.createdAt} > coalesce((select max(${messages.createdAt}) from ${messages} where ${messages.sessionId} = ${chatId} and ${messages.role} = 'user'), 'epoch'))`.mapWith(Number),
      })
      .from(asks)
      .where(eq(asks.fromSessionId, chatId));
    if ((counts?.working ?? 0) >= MAX_WORKING) return `${MAX_WORKING} threads are already at work. Start this once one of them stops.`;
    if ((counts?.unasked ?? 0) >= MAX_UNASKED) return "That's a lot started without hearing from the person. Tell them where things stand, and ask whether to go on.";
    return null;
  }

  /** Puts the words in the thread and has it answered. Null: it's under way. */
  async function give(ownerSub: string, chat: { id: string; title: string | null }, threadId: string, words: string, alias: string, identity: Identity | null, forAskId: string | null): Promise<string | null> {
    const from: ThreadLink[] = [{ id: chat.id, way: "from", title: titleOf(chat.title).slice(0, 200) }];
    const [ask] = await db.insert(asks).values({ ownerSub, fromSessionId: chat.id, toSessionId: threadId, forAskId }).returning({ id: asks.id });
    // A thread in the middle of an answer reads it at its next step, or after.
    if (starter!.busy(ownerSub, threadId)) {
      const queued = await store.enqueue(ownerSub, threadId, { content: words, alias, steer: true, threads: from });
      if (Array.isArray(queued)) return null;
      await db.delete(asks).where(eq(asks.id, ask!.id));
      return "That thread has too much waiting already.";
    }
    await store.append(ownerSub, threadId, { role: "user", content: words, alias, threads: from });
    const reason = await starter!.start(ownerSub, threadId, alias, identity);
    if (reason) await db.delete(asks).where(eq(asks.id, ask!.id));
    return reason;
  }

  /** A new thread with its first words, or why there's none. */
  async function open(ownerSub: string, chat: Session, how: { title: string; words: string; expert: string; repo: TaskRepo | null; alias: string; identity: Identity | null; forAskId: string | null }): Promise<{ id: string } | { reason: string }> {
    const made = await store.create(ownerSub, { partition: chat.partition, ...(how.repo && { repo: how.repo }) });
    await store.update(ownerSub, made.id, { projectId: chat.projectId, expert: expertCalled(how.expert, await experts.list(ownerSub)) ?? "general", ...(chat.budgetId && { budgetId: chat.budgetId }) });
    await store.autoName(ownerSub, made.id, how.title);
    const reason = await give(ownerSub, chat, made.id, how.words, aliasFor(how.repo, how.alias), how.identity, how.forAskId);
    if (!reason) return { id: made.id };
    await store.remove(ownerSub, made.id);
    return { reason };
  }
  const aliasFor = (repo: TaskRepo | null, alias: string) => (repo && starter!.knows(DEFAULT_TASK_ALIAS) ? DEFAULT_TASK_ALIAS : alias);
  const NO_REPO = "That repo can't be used: it must be an https address, with no sign-in in it.";
  const repoCalled = (chat: Session, known: TaskRepo[], remote: string): TaskRepo | null =>
    TaskRepo.safeParse([...(chat.repo ? [chat.repo] : []), ...known].find((it) => it.remote === remote) ?? { remote }).data ?? null;

  const own: OwnThreads = {
    open,
    repoCalled: async (ownerSub, chat, remote) => repoCalled(chat, (await projectOf(ownerSub, chat.projectId))?.repos ?? [], remote) ?? NO_REPO,
    say: async (ownerSub, chat, threadId, words, alias, identity, forAskId = null) => give(ownerSub, chat, threadId, words, aliasFor((await store.get(ownerSub, threadId))?.repo ?? null, alias), identity, forAskId),
    stop: async (ownerSub, chatId, threadIds) => {
      await db.update(asks).set({ state: "stopped", updatedAt: sql`now()`, toldAt: sql`now()` }).where(and(eq(asks.ownerSub, ownerSub), eq(asks.fromSessionId, chatId), inArray(asks.toSessionId, threadIds), inArray(asks.state, ["working", "needs_you"])));
      await starter?.stop(ownerSub, null, threadIds);
    },
  };
  const goals = createGoals(db, store, between, own, experts);
  const making = workspace && createSkillMaking(db, store, workspace, experts, own, (ownerSub, chatId) => starter?.busy(ownerSub, chatId) ?? false);
  const factories = createFactories(db, store, own, chatOf, experts);
  between.alsoStop((ownerSub, askId) => factories.stopFor(ownerSub, askId));

  /** What a thread waits on when it would ask another project. */
  const permitOf = async (threadId: string) => {
    const { permit } = await between.waiting(threadId);
    return permit && `Ask ${permit}?`;
  };

  const inProjectChat = (session: Session) => session.kind === "project_chat" && session.projectId !== null;

  const startThread: ChatTool = {
    name: "start_thread",
    description: "Start a thread in this project: an agent takes on one job by itself, and this chat is told when it stops. Use it for work that takes longer than an answer, or that changes files. Never use it for a reminder, a to-do, or anything the person does themselves.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "The job in three to six plain words, such as \"Shorter settings menus\"." },
        instructions: { type: "string", description: "What to do, complete enough for someone who sees only this. Use the person's own words." },
        expert: { type: "string", description: skills ? `${EXPERT_ARG} When none of them knows this field, name the one it needs, such as "Sound".` : EXPERT_ARG },
        // General is always there to pick, so what the job takes is asked for by itself.
        ...(skills && { field: { type: "string", description: "The trade someone would need years in to do this job well, in one to three plain words, such as \"Law\", \"Sound\", or \"Front end\". \"Any\" when anyone could do it." } }),
        repo: { type: "string", description: "Only when the job changes files in a repo: its https address, one of this project's repos or one the person named." },
      },
      required: ["title", "instructions", "expert", ...(skills ? ["field"] : [])],
    },
    allowed: inProjectChat,
    async run(text, call) {
      const args = parsed(StartArgs, text);
      if (!args) return refused("A thread needs a title and instructions.");
      const chat = await store.get(call.ownerSub, call.sessionId);
      const project = await projectOf(call.ownerSub, chat?.projectId ?? null);
      if (!chat || !project || !starter || !call.reply) return refused("Threads can't be started here.");
      const stop = (call.reply.telling && ((await partToCome(db, chat.id, project.id)) || (await stepToCome(db, chat.id, call.reply.telling)))) || (await full(chat.id));
      if (stop) return refused(stop);
      // A model that leaves it out, or makes one up, still gets its thread: one nobody in particular is in charge of.
      const known = expertCalled(args.expert ?? "", await experts.list(call.ownerSub));
      const missing = !known ? args.expert || args.field : known === "general" && args.field && !/^(any|anyone|none|general)\b/i.test(args.field) && !expertCalled(args.field, await experts.list(call.ownerSub)) ? args.field : null;
      const instead = !missing || call.reply.forAsk ? null : await skills?.instead(call.identity, chat.id, missing, args.title, (await making?.tools(chat).catch(() => []))?.length === 1);
      if (instead) return instead;
      const expert = known ?? "general";
      let repo: TaskRepo | null = null;
      if (args.repo) {
        repo = repoCalled(chat, project.repos, args.repo);
        if (!repo) return refused(NO_REPO);
      }
      const title = args.title.slice(0, TITLE_CHARS);
      const made = await open(call.ownerSub, chat, { title, words: args.instructions, expert, repo, alias: call.reply.alias, identity: call.identity, forAskId: call.reply.forAsk ?? null });
      if ("reason" in made) return refused(made.reason);
      call.reply.link({ id: made.id, way: "started", title });
      return JSON.stringify({ started: true, thread: made.id, title, expert });
    },
  };

  const sendToThread: ChatTool = {
    name: "send_to_thread",
    description: "Say something more to a thread of this project that already has the job: a change, an answer the person gave, or the next step.",
    parameters: {
      type: "object",
      properties: {
        thread: { type: "string", description: "The thread's id, from the list of this project's threads." },
        message: { type: "string", description: "What to tell it. It sees only this and its own chat." },
      },
      required: ["thread", "message"],
    },
    allowed: inProjectChat,
    async run(text, call) {
      const args = parsed(SendArgs, text);
      if (!args) return refused("Give the thread's id and a message.");
      const [chat, thread] = await Promise.all([store.get(call.ownerSub, call.sessionId), store.get(call.ownerSub, args.thread)]);
      if (!chat?.projectId || !starter || !call.reply || !thread || thread.kind !== "conversation" || thread.projectId !== chat.projectId || thread.partition !== chat.partition) return refused("There's no such thread in this project.");
      const stop = await full(chat.id);
      if (stop) return refused(stop);
      const alias = thread.repo && starter.knows(DEFAULT_TASK_ALIAS) ? DEFAULT_TASK_ALIAS : call.reply.alias;
      const reason = await give(call.ownerSub, chat, thread.id, args.message, alias, call.identity, call.reply.forAsk ?? null);
      if (reason) return refused(reason);
      call.reply.link({ id: thread.id, way: "started", title: titleOf(thread.title).slice(0, 200) });
      return JSON.stringify({ sent: true, thread: thread.id, title: titleOf(thread.title) });
    },
  };

  return {
    tools: [startThread, sendToThread, ...goals.tools, ...factories.tools, ...between.tools],
    /** How this project and others ask each other. */
    between,
    /** Goals this project leads and shares with others. */
    goals,
    /** Steps this project repeats, and what's going through them. */
    factories,
    /** The experts the person added. */
    experts,
    /** What experts have from the person's workspace. Null: there's no workspace here. */
    skills: skills && {
      ...skills,
      async kit(ownerSub: string, identity: Identity | null, session: Session, opened?: Opened) {
        const kit = await skills.kit(ownerSub, identity, session, opened);
        const more = (kit && (await making?.tools(session).catch(() => []))) || [];
        return kit && more.length ? { ...kit, rule: `${kit.rule} ${OFFER_RULE}`, tools: [...kit.tools, ...more] } : kit;
      },
    },
    /** Skills made for a field that has none, once the person says so. */
    making,
    /** What the expert in charge of a thread is told. */
    ruleFor: async (ownerSub: string, id: string | null | undefined): Promise<string | null> => expertRule(id) ?? (id ? expertRule(id, (await experts.list(ownerSub)).find((it) => it.id === id)) : null),

    startWith(it: Starter, ended: (ownerSub: string, chatId: string) => void) {
      starter = it;
      // A shared goal hears first, so its next part is on its way when its chat is told.
      between.startWith(it, (ownerSub, chatId) => void goals.moved(ownerSub, chatId).finally(() => ended(ownerSub, chatId)));
    },

    /** The calls that gave work to threads in a chat's newest replies, by the reply's id, as the model made them. Only the words and the thread are kept of a call, so they're put back together from the thread. */
    async callsIn(chatId: string, all: readonly Message[]): Promise<Map<string, MadeCall[]>> {
      const gave = all.flatMap((it) => (it.role === "assistant" ? (it.threads ?? []).flatMap((link) => (link.way === "started" ? [{ message: it.id, thread: link.id }] : [])) : []));
      const ids = [...new Set(gave.map((it) => it.thread))];
      if (!ids.length) return new Map();
      const [rows, said] = await Promise.all([
        db.select({ id: sessions.id, title: sessions.title, expert: sessions.expert, repo: sessions.repoRemote }).from(sessions).where(inArray(sessions.id, ids)),
        db.select({ thread: messages.sessionId, content: messages.content, threads: messages.threads }).from(messages).where(and(inArray(messages.sessionId, ids), eq(messages.role, "user"))).orderBy(asc(messages.seq)),
      ]);
      const made = new Map<string, MadeCall[]>();
      const nth = new Map<string, number>();
      for (const { message, thread } of gave) {
        const at = nth.get(thread) ?? 0;
        nth.set(thread, at + 1);
        const it = rows.find((row) => row.id === thread);
        const words = said.filter((one) => one.thread === thread && one.threads?.some((link) => link.way === "from" && link.id === chatId))[at]?.content;
        if (!it || !words) continue;
        const call: MadeCall = at
          ? { name: "send_to_thread", arguments: JSON.stringify({ thread, message: words }), answered: JSON.stringify({ sent: true, thread }) }
          : { name: "start_thread", arguments: JSON.stringify({ title: titleOf(it.title), instructions: words, expert: it.expert ?? "general", ...(it.repo && { repo: it.repo }) }), answered: JSON.stringify({ started: true, thread }) };
        made.set(message, [...(made.get(message) ?? []), call]);
      }
      return new Map([...made].slice(-CALLS_SHOWN));
    },

    /** What the project's chat knows of its repos and threads before it answers. */
    async about(ownerSub: string, chat: Session): Promise<string | null> {
      const project = await projectOf(ownerSub, chat.projectId);
      if (!project) return null;
      // Named in full: a query on one table writes its columns bare, and inside these "id" would be the inner table's own.
      const outer = sql.raw('"sessions"."id"');
      const rows = await db
        .select({
          id: sessions.id,
          title: sessions.title,
          expert: sessions.expert,
          ask: sql<AskState | null>`(select ${asks.state} from ${asks} where ${asks.toSessionId} = ${outer} order by ${asks.createdAt} desc limit 1)`,
          task: sql<string | null>`(select ${tasks.state}::text from ${tasks} where ${tasks.sessionId} = ${outer} order by ${tasks.createdAt} desc limit 1)`,
        })
        .from(sessions)
        .where(and(eq(sessions.ownerSub, ownerSub), eq(sessions.projectId, project.id), ne(sessions.kind, "project_chat"), isNull(sessions.archivedAt)))
        .orderBy(desc(sessions.updatedAt))
        .limit(LISTED);
      const questions = new Map(await Promise.all(rows.filter((it) => it.ask === "needs_you" && !it.task).map(async (it) => [it.id, await store.questionOf(it.id)] as const)));
      const standing = ({ ask, task }: (typeof rows)[number]) => {
        // The work itself knows better than what was last told of it: the person may have dealt with it since.
        const state = task ?? ask;
        if (state === "needs_you") return "waiting for the person";
        if (state === "failed") return "couldn't finish";
        if (state === "working" || state === "queued" || state === "running" || state === "paused") return "at work";
        return "nothing going on";
      };
      const repos = [...new Map([...(chat.repo ? [chat.repo] : []), ...project.repos].map((it) => [it.remote, it])).values()];
      const added = await experts.list(ownerSub);
      const picks = added.filter((it) => !it.removed);
      const parts = [
        picks.length ? `Experts the person added:\n${picks.map((it) => `- ${it.name}: ${it.covers}`).join("\n")}` : "",
        repos.length ? `Repos:\n${repos.map((it) => `- ${it.remote}${it.remote === (chat.repo?.remote ?? project.defaultRepo) ? " (the one to use unless they say otherwise)" : ""}`).join("\n")}` : "",
        rows.length ? `Threads:\n${rows.map((it) => `- ${titleOf(it.title)} (id ${it.id}${expertName(it.expert, added) ? `, ${expertName(it.expert, added)}` : ""}): ${standing(it)}${questions.get(it.id) ? `, who was asked "${questions.get(it.id)!.question}"` : ""}`).join("\n")}` : "",
      ].filter(Boolean);
      return parts.length ? parts.join("\n\n") : null;
    },

    /** A thread's turn is over. Returns the chats to tell. The person's own Stop is no news to them. */
    async over(ownerSub: string, threadId: string, { state, words }: Over): Promise<string[]> {
      const rows = await db
        .update(asks)
        .set({ state, words: words?.slice(0, WORDS_CHARS) ?? null, updatedAt: sql`now()`, toldAt: state === "stopped" ? sql`now()` : null })
        .where(and(eq(asks.ownerSub, ownerSub), eq(asks.toSessionId, threadId), inArray(asks.state, ["working", "needs_you"])))
        .returning({ chat: asks.fromSessionId });
      for (const chat of new Set(rows.map((it) => it.chat))) {
        await goals.moved(ownerSub, chat);
        await factories.moved(ownerSub, chat);
      }
      return state === "stopped" ? [] : [...new Set(rows.map((it) => it.chat))];
    },

    /** What a chat hasn't been told yet, oldest first, a thread once however much was asked of it. */
    async untold(chatId: string): Promise<{ reports: Report[]; askIds: string[] }> {
      const rows = await db
        .select({ askId: asks.id, threadId: asks.toSessionId, title: sessions.title, state: asks.state, words: asks.words, forAsk: asks.forAskId, firstOf: sql<string | null>`(select ${ownTable.name} from ${ownTable} where ${ownTable.id}::text = ${sessions.expert} and ${ownTable.ownerSub} = ${sessions.ownerSub} and ${ownTable.skills} <> '[]'::jsonb and not exists (select 1 from ${sessions} earlier where earlier.expert = ${sessions.expert} and earlier.created_at < ${sessions.createdAt}))` })
        .from(asks)
        .innerJoin(sessions, eq(sessions.id, asks.toSessionId))
        .where(and(eq(asks.fromSessionId, chatId), isNull(asks.toldAt), ne(asks.state, "working")))
        .orderBy(asc(asks.updatedAt), asc(asks.createdAt));
      const latest = new Map(rows.map((it) => [it.threadId, { ...it, state: it.state as Report["state"], title: titleOf(it.title).slice(0, 200) }]));
      const reports = await Promise.all([...latest.values()].map(async (it) => ({ ...it, question: it.state === "needs_you" ? ((await store.questionOf(it.threadId))?.question ?? (await permitOf(it.threadId))) : null })));
      return { reports, askIds: rows.map((it) => it.askId) };
    },

    /** Told, unless the thread has moved on since what was said. */
    async told(reports: Report[], askIds: string[]): Promise<void> {
      for (const { threadId, state, words } of reports) {
        await db.update(asks).set({ toldAt: sql`now()` }).where(and(inArray(asks.id, askIds), eq(asks.toSessionId, threadId), eq(asks.state, state), sql`${asks.words} is not distinct from ${words}`));
      }
    },

    /** At start-up: a plain answer that a restart cut off has failed. Work in a repo goes on by itself. Returns who to tell. */
    async recover(): Promise<{ ownerSub: string; chatId: string }[]> {
      await db
        .update(asks)
        .set({ state: "failed", words: "Warpcore restarted before it finished.", updatedAt: sql`now()` })
        .where(and(eq(asks.state, "working"), sql`not exists (select 1 from ${tasks} where ${tasks.sessionId} = ${asks.toSessionId} and ${tasks.state} in ('queued', 'running', 'paused'))`));
      return db.selectDistinct({ ownerSub: asks.ownerSub, chatId: asks.fromSessionId }).from(asks).where(and(isNull(asks.toldAt), ne(asks.state, "working")));
    },
  };
}

export type Threads = ReturnType<typeof createThreads>;
