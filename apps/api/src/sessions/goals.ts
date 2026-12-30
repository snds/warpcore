import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { type Identity, type Session, type TaskRepo } from "@warpcore/contracts";
import { GOAL_ADD_TOOL, GOAL_TOOL, MAX_GOAL_PARTS, type Goal, type GoalPart, type GoalPartState } from "@warpcore/contracts/project-asks";
import { z } from "zod";
import type { Db } from "../db/client";
import { asks, goalParts, goals, projectAsks, projects } from "../db/schema";
import { QUOTED_SOURCES, quoteData } from "../prompt/quote";
import { EXPERT_ARG, expertCalled } from "./experts";
import type { OwnExperts } from "./own-experts";
import type { ProjectAsks } from "./project-asks";
import type { ChatTool } from "./replies";
import type { SessionStore } from "./store";

/**
 * A goal several projects share (agent roles canvas, approved by Sean 2026-12-29). The chat of one project plans who
 * does what, and the person's one OK covers that whole list. From then on Warpcore starts each part itself, as soon as
 * the parts it needs are done: another project's as something asked of it, its own as a thread. No model decides when.
 */

const TITLE_CHARS = 80;
const WORDS_CHARS = 8_000;
/** Of what an earlier part came to, for the ones that need it. */
const RESULT_CHARS = 3_000;
const LISTED = 5;

export const GOALS_RULE = [
  "This project leads the goals listed under \"goals this project shares with others\". The person sees each one's checklist, kept up to date for them, so don't repeat it.",
  "Warpcore starts every part of a goal by itself, once the parts it waits for are done. Never start a part, ask another project for it, or do its work here.",
  "When a part ends, say in a sentence or two what came of it. The list says which parts are done: never say one is before it does. When all of them have, say what the person has now. When one failed, say why, and that they can try it again on the list.",
  "When what a part came to shows that another project needs work that isn't on the list, offer it with add_to_goal. The person decides whether it joins.",
  "To change a goal that hasn't started, propose it again with propose_goal, whole: the new list takes the old one's place.",
].join(" ");

const PartArgs = z.object({
  project: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(500),
  instructions: z.string().trim().min(1).max(20_000),
  after: z.array(z.coerce.number().int()).nullish(),
  expert: z.string().trim().max(100).nullish(),
  repo: z.string().trim().max(2048).nullish(),
});
const Args = z.object({ title: z.string().trim().min(1).max(500), parts: z.array(PartArgs).min(1).max(30) });
const AddArgs = PartArgs.extend({ goal: z.string().trim().max(500).nullish() });
const PART_FIELDS = {
  project: { type: "string", description: "Whose part it is: this project's name, or one from the list of other projects." },
  title: { type: "string", description: "The part in three to seven plain words, starting with a verb." },
  instructions: { type: "string", description: "What to do and what to hand back, complete enough for someone who sees only this. Use the person's own words where they matter." },
  after: { type: "array", items: { type: "integer" }, description: "The numbers of the parts whose result it uses, counting from 1, such as [1]. Without the number, it starts at once and never sees that result. [] when it needs none." },
  expert: { type: "string", description: `Only for this project's own parts. ${EXPERT_ARG}` },
  repo: { type: "string", description: "Only for this project's own parts that change files in a repo: its https address." },
};
const PART_NEEDS = ["project", "title", "instructions", "after"];
const argsIn = <T>(shape: z.ZodType<T>, text: string): T | null => {
  try {
    return shape.safeParse(JSON.parse(text || "{}")).data ?? null;
  } catch {
    return null;
  }
};
const refused = (reason: string) => JSON.stringify({ done: false, reason });
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The shared goal something asked of another project is part of. */
export async function goalOf(db: Db, askId: string): Promise<string | undefined> {
  return (await db.select({ title: goals.title }).from(goalParts).innerJoin(goals, eq(goals.id, goalParts.goalId)).where(eq(goalParts.askId, askId)).limit(1))[0]?.title;
}

/** Told of one part's end, a model likes to hurry the next one along itself (seen with a real one): that part starts by itself. It may have finished while a slow one was still writing, so a goal just done counts too. */
export async function partToCome(db: Db, chatId: string, projectId: string): Promise<string | null> {
  const [part] = await db
    .select({ title: goalParts.title })
    .from(goalParts)
    .innerJoin(goals, eq(goals.id, goalParts.goalId))
    .where(and(eq(goals.sessionId, chatId), or(eq(goals.state, "working"), and(eq(goals.state, "done"), sql`${goals.updatedAt} > now() - interval '1 hour'`)), eq(goalParts.projectId, projectId), inArray(goalParts.state, ["waiting", "working", "done"])))
    .limit(1);
  return part ? `"${part.title}" is on the shared goal's list, so Warpcore starts it by itself, or already has. Only tell the person what has ended.` : null;
}

type Row = typeof goals.$inferSelect;
type Part = typeof goalParts.$inferSelect;
/** What a project's own threads offer a goal. */
export type OwnThreads = {
  open: (ownerSub: string, chat: Session, how: { title: string; words: string; expert: string; repo: TaskRepo | null; alias: string; identity: Identity | null; forAskId: string | null }) => Promise<{ id: string } | { reason: string }>;
  /** The repo by that address, or why it can't be used. */
  repoCalled: (ownerSub: string, chat: Session, remote: string) => Promise<TaskRepo | string>;
  say: (ownerSub: string, chat: Session, threadId: string, words: string, alias: string, identity: Identity | null, forAskId?: string | null) => Promise<string | null>;
  stop: (ownerSub: string, chatId: string, threadIds: string[]) => Promise<void>;
};

export function createGoals(db: Db, store: SessionStore, between: Pick<ProjectAsks, "others" | "allowedBetween" | "sendFor" | "takeBack" | "again">, threads: OwnThreads, experts: Pick<OwnExperts, "list">) {
  /** One thing at a time for each goal, so two parts ending together can't both start the next one. */
  const turns = new Map<string, Promise<unknown>>();
  function inTurn<T>(id: string, run: () => Promise<T>): Promise<T> {
    const mine = (turns.get(id) ?? Promise.resolve()).then(run, run);
    const kept = mine.catch(() => undefined).finally(() => turns.get(id) === kept && turns.delete(id));
    turns.set(id, kept);
    return mine;
  }

  const find = async (ownerSub: string, id: string): Promise<Row | null> => (await db.select().from(goals).where(and(eq(goals.id, id), eq(goals.ownerSub, ownerSub))))[0] ?? null;
  const move = async (id: string, from: Row["state"][], state: Row["state"]): Promise<Row | null> =>
    (await db.update(goals).set({ state, updatedAt: sql`now()` }).where(and(eq(goals.id, id), inArray(goals.state, from))).returning())[0] ?? null;
  const partsOf = async (goalId: string) => db.select({ part: goalParts, project: projects.name }).from(goalParts).innerJoin(projects, eq(projects.id, goalParts.projectId)).where(eq(goalParts.goalId, goalId)).orderBy(asc(goalParts.position));
  const onList = (part: Pick<Part, "state">) => part.state !== "offered" && part.state !== "left_out";
  const setPart = (id: string, change: Partial<Part>) => db.update(goalParts).set(change).where(eq(goalParts.id, id));

  /** How what does a part stands. Null: nothing does it any more. */
  async function standing(goal: Row, part: Part): Promise<{ state: GoalPartState; needsYou: boolean; chatId: string | null; words: string | null } | null> {
    if (part.askId) {
      const [ask] = await db.select().from(projectAsks).where(eq(projectAsks.id, part.askId));
      if (!ask) return null;
      const state = ask.state === "answered" ? "done" : ask.state === "taken_back" || ask.state === "declined" ? "stopped" : ask.state === "cant" || ask.state === "no_answer" ? "failed" : "working";
      return { state, needsYou: ask.state === "needs_you", chatId: ask.toSessionId, words: ask.answer };
    }
    if (!part.threadId) return null;
    const [ask] = await db.select().from(asks).where(and(eq(asks.toSessionId, part.threadId), eq(asks.fromSessionId, goal.sessionId))).orderBy(desc(asks.createdAt)).limit(1);
    return ask ? { state: ask.state === "needs_you" ? "working" : ask.state, needsYou: ask.state === "needs_you", chatId: part.threadId, words: ask.words } : null;
  }

  const forOther = (part: Part, before: { part: Part; project: string }[]) =>
    [part.words, ...before.map((it) => `${it.project} has done its part, "${it.part.title}":\n${it.part.result ?? "Done."}`)].join("\n\n");
  const forOwn = (part: Part, goal: Row, before: { part: Part; project: string }[]) =>
    [part.words, `This is part of a goal shared with other projects: ${goal.title}`, ...before.map((it) => quoteData(`${QUOTED_SOURCES.linkedRequest}, answer from ${it.project}`, it.part.result ?? "Done."))].join("\n\n");

  async function begin(goal: Row, { part }: { part: Part }, before: { part: Part; project: string }[], identity: Identity | null): Promise<void> {
    const failed = (result: string) => setPart(part.id, { state: "failed", result });
    const chat = await store.get(goal.ownerSub, goal.sessionId);
    if (!chat) return void (await failed("The chat that leads this is gone."));
    await setPart(part.id, { state: "working", result: null, askId: null, threadId: null });
    if (part.projectId === goal.projectId) {
      const made = await threads.open(goal.ownerSub, chat, { title: part.title, words: forOwn(part, goal, before), expert: part.expert ?? "general", repo: part.repo, alias: goal.alias, identity, forAskId: null });
      return void ("id" in made ? await setPart(part.id, { threadId: made.id }) : await failed(made.reason));
    }
    // The person may have said so after they started it.
    if ((await between.allowedBetween(goal.projectId, part.projectId)) === "never") return void (await failed("These two projects may not ask each other."));
    await setPart(part.id, { askId: await between.sendFor({ ownerSub: goal.ownerSub, fromProjectId: goal.projectId, fromSessionId: goal.sessionId, toProjectId: part.projectId, words: forOther(part, before), alias: goal.alias }, goal.title, identity) });
  }

  /** Brings a goal up to date with what its parts came to, and starts the ones whose turn it is. Safe to call at any time. */
  async function bringUp(goalId: string, identity: Identity | null): Promise<void> {
    const [goal] = await db.select().from(goals).where(eq(goals.id, goalId));
    if (goal?.state !== "working") return;
    for (const { part } of await partsOf(goalId)) {
      if (part.state !== "working") continue;
      const now = await standing(goal, part);
      if (now?.state !== "working") await setPart(part.id, now ? { state: now.state, result: now.words } : { state: "failed", result: "What was working on it is gone." });
    }
    const rows = await partsOf(goalId);
    if (rows.filter((it) => onList(it.part)).every((it) => it.part.state === "done")) return void (await move(goalId, ["working"], "done"));
    for (const row of rows) {
      const before = rows.filter((it) => row.part.needs.includes(it.part.position));
      if (row.part.state === "waiting" && before.every((it) => it.part.state === "done")) await begin(goal, row, before, identity);
    }
  }

  async function view(goal: Row): Promise<Goal> {
    const [[lead], rows] = await Promise.all([db.select({ id: projects.id, name: projects.name }).from(projects).where(eq(projects.id, goal.projectId)), partsOf(goal.id)]);
    const parts = await Promise.all(
      rows.map(async ({ part, project }): Promise<GoalPart> => {
        const now = await standing(goal, part);
        const waitsFor = part.state === "waiting" ? [...new Set(rows.filter((it) => part.needs.includes(it.part.position) && it.part.state !== "done").map((it) => it.project))] : [];
        return { id: part.id, project: { id: part.projectId, name: project }, title: part.title, words: part.words, state: part.state, needsYou: part.state === "working" && now?.needsYou === true, waitsFor, result: part.result, chatId: now?.chatId ?? null };
      }),
    );
    return { id: goal.id, sessionId: goal.sessionId, lead: lead!, title: goal.title, state: goal.state, parts };
  }
  const viewOf = async (ownerSub: string, id: string) => {
    const goal = await find(ownerSub, id);
    return goal && view(goal);
  };

  type NewPart = Omit<typeof goalParts.$inferInsert, "goalId">;
  /** What a model wrote as a part, made ready to keep, or why it can't be one. `at`: its place, after the ones it may wait for. */
  async function partFrom(ownerSub: string, chat: Session, project: typeof projects.$inferSelect, it: z.infer<typeof PartArgs>, at: number): Promise<NewPart | string> {
    const list = [{ id: project.id, name: project.name }, ...(await between.others(ownerSub, project))];
    const whose = list.find((one) => same(one.name, it.project));
    if (!whose) return `There's no project called ${it.project}. These can take part: ${list.map((one) => one.name).join(", ")}.`;
    if (whose.id !== project.id && (await between.allowedBetween(project.id, whose.id)) === "never") return `The person doesn't want ${project.name} and ${whose.name} to ask each other. Leave it out, and tell them.`;
    const needs = [...new Set(it.after ?? [])].map((nth) => nth - 1);
    if (needs.some((nth) => nth < 0 || nth >= at)) return `Part ${at + 1} can only come after parts listed before it, counting from 1. Put them in the order they happen.`;
    const own = whose.id === project.id;
    const repo = own && it.repo ? await threads.repoCalled(ownerSub, chat, it.repo) : null;
    if (typeof repo === "string") return repo;
    return { position: at, projectId: whose.id, title: it.title.slice(0, TITLE_CHARS), words: it.instructions.slice(0, WORDS_CHARS), needs, expert: own ? (expertCalled(it.expert ?? "", await experts.list(ownerSub)) ?? "general") : null, repo };
  }
  const leading = async (ownerSub: string, sessionId: string) => {
    const chat = await store.get(ownerSub, sessionId);
    const [project] = chat?.projectId ? await db.select().from(projects).where(and(eq(projects.id, chat.projectId), eq(projects.ownerSub, ownerSub))) : [];
    return chat && project && !project.unsorted ? { chat, project } : null;
  };

  const add: ChatTool = {
    name: GOAL_ADD_TOOL,
    description: "Offer one more part for a shared goal this project leads, when what came back shows that a project not on its list needs work too. The person sees it under your message and decides. Say in a sentence why it's needed.",
    parameters: {
      type: "object",
      properties: { goal: { type: "string", description: "The goal's title, when this project leads more than one." }, ...PART_FIELDS },
      required: PART_NEEDS,
    },
    allowed: (session) => session.kind === "project_chat" && session.projectId !== null,
    written: true,
    keepCall: (text) => argsIn(AddArgs, text) !== null,
    async run(text, call) {
      const args = argsIn(AddArgs, text);
      if (!args) return refused("Give the part a project, a title, and instructions.");
      const lead = await leading(call.ownerSub, call.sessionId);
      if (!lead || !call.reply?.keep) return refused("Nothing can be added from here.");
      const going = await db.select().from(goals).where(and(eq(goals.sessionId, lead.chat.id), inArray(goals.state, ["working", "done"]))).orderBy(desc(goals.updatedAt));
      const goal = args.goal ? going.find((it) => same(it.title, args.goal!)) : going[0];
      if (!goal) return refused(going.length ? `There's no such goal. These are: ${going.map((it) => it.title).join(", ")}.` : "No shared goal is under way here. Plan one with propose_goal.");
      return inTurn(goal.id, async () => {
        const rows = await partsOf(goal.id);
        if (rows.filter((it) => it.part.state !== "left_out").length >= MAX_GOAL_PARTS) return refused(`A goal has at most ${MAX_GOAL_PARTS} parts.`);
        const left = rows.find((it) => it.part.state === "left_out" && same(it.project, args.project));
        if (left) return refused(`The person left ${left.project} out of this goal. Do without it.`);
        if (rows.some((it) => it.part.state === "offered" && same(it.project, args.project))) return refused("That's already offered, and waits for the person.");
        const part = await partFrom(call.ownerSub, lead.chat, lead.project, args, (rows.at(-1)?.part.position ?? -1) + 1);
        if (typeof part === "string") return refused(part);
        if (part.needs!.some((nth) => !rows.some((it) => it.part.position === nth && onList(it.part)))) return refused("It can only wait for parts that are on the list.");
        const [made] = await db.insert(goalParts).values({ ...part, goalId: goal.id, state: "offered" }).returning({ id: goalParts.id });
        const { name } = (await partsOf(goal.id)).filter((it) => it.part.id === made!.id).map((it) => ({ name: it.project }))[0]!;
        call.reply!.keep!(JSON.stringify({ goal: goal.id, part: made!.id, project: name }));
        return JSON.stringify({ offered: true, next: "The person sees it under your message and decides. Stop here, and don't ask them about it." });
      });
    },
  };

  const tool: ChatTool = {
    name: GOAL_TOOL,
    description: [
      "Plan a goal that needs finished work from two or more of the person's projects, this one included. The person sees who does what and starts it with one press. After that each part starts by itself, in order.",
      "Use it when they want something done in several projects. For a question, or one thing from one other project, use ask_project instead. For work in this project alone, use start_thread.",
      "Before calling it, say in one short sentence that you'd lead it from here. Don't write the list out: it shows under your message.",
    ].join(" "),
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "What the person will have at the end, in three to eight plain words, such as \"The same date picker in every app\"." },
        parts: {
          type: "array",
          minItems: 2,
          maxItems: MAX_GOAL_PARTS,
          description: "In the order they happen. Give each project only what it owns, and only what the person asked for.",
          items: {
            type: "object",
            properties: PART_FIELDS,
            required: PART_NEEDS,
          },
        },
      },
      required: ["title", "parts"],
    },
    allowed: (session) => session.kind === "project_chat" && session.projectId !== null,
    written: true,
    keepCall: (text) => argsIn(Args, text) !== null,
    async run(text, call) {
      const args = argsIn(Args, text);
      if (!args) return refused("Give the goal a title, and each part a project, a title, and instructions.");
      const lead = await leading(call.ownerSub, call.sessionId);
      if (!lead || !call.reply?.keep) return refused("A shared goal can't be planned from here.");
      // Told that a part ended, a model may plan the same goal over again (seen with a real one).
      if (call.reply.telling) return refused("The person hasn't asked for a new goal. Only tell them what has ended.");
      // Its own list would go on past the ask it came from, and past what the person allowed there.
      if (call.reply.forAsk) return refused("Another project asked for this, so do only your own part of it. If it needs more projects, say so in your answer.");
      if (args.parts.length > MAX_GOAL_PARTS) return refused(`At most ${MAX_GOAL_PARTS} parts. Put work for the same project together.`);
      const { chat, project } = lead;
      const parts: NewPart[] = [];
      for (const [at, it] of args.parts.entries()) {
        const part = await partFrom(call.ownerSub, chat, project, it, at);
        if (typeof part === "string") return refused(part);
        parts.push(part);
      }
      if (new Set(parts.map((it) => it.projectId)).size < 2) return refused("That's all for one project, so it isn't a shared goal. Use start_thread for this project's own work, or ask_project for another's.");
      const title = args.title.slice(0, TITLE_CHARS);
      const under = await db.select({ title: goals.title }).from(goals).where(and(eq(goals.sessionId, chat.id), eq(goals.state, "working")));
      if (under.some((it) => same(it.title, title))) return refused("That goal is already under way. Its parts start by themselves.");
      const made = await db.transaction(async (tx) => {
        // One plan waits for the person at a time: a new one takes the last one's place.
        await tx.update(goals).set({ state: "declined", updatedAt: sql`now()` }).where(and(eq(goals.sessionId, chat.id), eq(goals.state, "draft")));
        const [goal] = await tx.insert(goals).values({ ownerSub: call.ownerSub, projectId: project.id, sessionId: chat.id, title, alias: call.reply!.alias }).returning({ id: goals.id });
        await tx.insert(goalParts).values(parts.map((it) => ({ ...it, goalId: goal!.id })));
        return goal!;
      });
      call.reply.keep(JSON.stringify({ goal: made.id, title }));
      return JSON.stringify({ planned: true, next: "The person sees the list under your message and decides whether it starts. Stop here: don't start any of it, and don't ask them about it." });
    },
  };

  return {
    tools: [tool, add],

    /** Goals at work in any of the person's projects, for Home, newest first. */
    async underWay(ownerSub: string): Promise<Goal[]> {
      return Promise.all((await db.select().from(goals).where(and(eq(goals.ownerSub, ownerSub), eq(goals.state, "working"))).orderBy(desc(goals.createdAt)).limit(20)).map(view));
    },

    /** The goals a chat leads, oldest first. Null: it isn't theirs. */
    async list(ownerSub: string, sessionId: string): Promise<Goal[] | null> {
      if (!(await store.get(ownerSub, sessionId))) return null;
      return Promise.all((await db.select().from(goals).where(and(eq(goals.ownerSub, ownerSub), eq(goals.sessionId, sessionId))).orderBy(asc(goals.createdAt))).slice(-50).map(view));
    },

    /** The person's one OK, for everything on the list. */
    async start(ownerSub: string, id: string, identity: Identity | null): Promise<Goal | null | "gone"> {
      if (!(await find(ownerSub, id))) return null;
      if (!(await move(id, ["draft"], "working"))) return "gone";
      await inTurn(id, () => bringUp(id, identity));
      return viewOf(ownerSub, id);
    },

    async decline(ownerSub: string, id: string): Promise<Goal | null | "gone"> {
      if (!(await find(ownerSub, id))) return null;
      return (await move(id, ["draft"], "declined")) ? viewOf(ownerSub, id) : "gone";
    },

    /** Everything under way for it stops, and nothing more starts. What's made stays. */
    async stop(ownerSub: string, id: string): Promise<Goal | null | "gone"> {
      if (!(await find(ownerSub, id))) return null;
      return inTurn(id, async () => {
        const goal = await move(id, ["working"], "stopped");
        if (!goal) return "gone";
        const going = (await partsOf(id)).filter((it) => it.part.state === "working");
        for (const { part } of going) {
          const now = await standing(goal, part);
          // One that finished just before it was stopped is done.
          await setPart(part.id, now && now.state !== "working" ? { state: now.state, result: now.words } : { state: "stopped" });
          if (part.askId) await between.takeBack(ownerSub, part.askId, true);
        }
        const own = going.flatMap((it) => it.part.threadId ?? []);
        if (own.length) await threads.stop(ownerSub, goal.sessionId, own);
        return viewOf(ownerSub, id);
      });
    },

    /** The person lets one more part join. One OK covered the list as it was, so this is its own. */
    async add(ownerSub: string, id: string, partId: string, identity: Identity | null): Promise<Goal | null | "gone"> {
      if (!(await find(ownerSub, id))) return null;
      return inTurn(id, async () => {
        const part = (await partsOf(id)).find((it) => it.part.id === partId)?.part;
        if (!part) return null;
        // One that was done goes on with it.
        if (part.state !== "offered" || !(await move(id, ["working", "done"], "working"))) return "gone";
        await setPart(part.id, { state: "waiting" });
        await bringUp(id, identity);
        return viewOf(ownerSub, id);
      });
    },
    async leaveOut(ownerSub: string, id: string, partId: string): Promise<Goal | null | "gone"> {
      if (!(await find(ownerSub, id))) return null;
      return inTurn(id, async () => {
        const part = (await partsOf(id)).find((it) => it.part.id === partId)?.part;
        if (!part) return null;
        if (part.state !== "offered") return "gone";
        await setPart(part.id, { state: "left_out" });
        return viewOf(ownerSub, id);
      });
    },

    /** One part that didn't come off, once more. */
    async again(ownerSub: string, id: string, partId: string, identity: Identity | null): Promise<Goal | null | "gone"> {
      const goal = await find(ownerSub, id);
      if (!goal) return null;
      return inTurn(id, async () => {
        const part = (await partsOf(id)).find((it) => it.part.id === partId)?.part;
        if (!part) return null;
        if ((await find(ownerSub, id))?.state !== "working" || (part.state !== "failed" && part.state !== "stopped")) return "gone";
        const chat = await store.get(ownerSub, goal.sessionId);
        const thread = part.threadId && chat ? await store.get(ownerSub, part.threadId) : null;
        const goesOn = part.askId ? (await between.again(ownerSub, part.askId, identity)) !== "gone" : thread ? (await threads.say(ownerSub, chat!, thread.id, "That didn't come off. Try it once more.", goal.alias, identity)) === null : false;
        await setPart(part.id, { state: goesOn ? "working" : "waiting", result: null });
        await bringUp(id, identity);
        return viewOf(ownerSub, id);
      });
    },

    /** Something a chat asked for has ended: the goals it leads may go on. It never fails what told it. */
    async moved(ownerSub: string, chatId: string): Promise<void> {
      try {
        for (const { id } of await db.select({ id: goals.id }).from(goals).where(and(eq(goals.ownerSub, ownerSub), eq(goals.sessionId, chatId), eq(goals.state, "working")))) {
          // Told in the middle of a turn, which may be what's waiting for this: it comes after, and nobody waits for it.
          const busy = turns.has(id);
          const turn = inTurn(id, () => bringUp(id, null));
          if (busy) void turn.catch(() => undefined);
          else await turn;
        }
      } catch (error) {
        console.error(`bringing a shared goal up to date failed: ${error instanceof Error ? error.name : "unknown"}`);
      }
    },
    /** At start-up: what ended while nobody could go on with it. */
    async recover(): Promise<void> {
      for (const { ownerSub, chatId } of await db.selectDistinct({ ownerSub: goals.ownerSub, chatId: goals.sessionId }).from(goals).where(eq(goals.state, "working"))) await this.moved(ownerSub, chatId);
    },

    /** What a chat knows of the goals it leads before it answers. Null: none. */
    async about(chatId: string): Promise<string | null> {
      const rows = await db.select().from(goals).where(eq(goals.sessionId, chatId)).orderBy(desc(goals.updatedAt)).limit(LISTED);
      if (rows.length === 0) return null;
      const HOW: Record<Row["state"], string> = { draft: "waits for the person to start it", working: "under way", done: "done", stopped: "the person stopped it", declined: "not started: the person said not now, or it was planned anew" };
      return (
        await Promise.all(
          rows.map(async (row) => {
            const { title, state, parts } = await view(row);
            return `${title} (${HOW[state]})\n${parts.map((it, at) => `${at + 1}. ${it.project.name}: ${it.title}${it.state === "offered" ? " (offered, waits for the person)" : it.state === "left_out" ? " (the person left it out)" : state === "draft" || state === "declined" ? "" : ` (${it.needsYou ? "needs the person" : it.waitsFor.length ? `waits for ${it.waitsFor.join(", ")}` : it.state})`}`).join("\n")}`;
          }),
        )
      ).join("\n\n");
    },
  };
}
export type Goals = ReturnType<typeof createGoals>;
