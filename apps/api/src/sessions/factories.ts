import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { type Identity, type Session, type TaskRepo } from "@warpcore/contracts";
import { FACTORY_RUN_TOOL, FACTORY_TOOL, GO_ON, MAX_FACTORY_STEPS, MAX_FACTORY_THINGS, type OwnExpert, PERSON_STEP, type AnswerStepRequest, type Factory, type FactoryRun, type FactoryRunStep, type FactoryStepState, type SaveFactoryRequest } from "@warpcore/contracts/project-asks";
import { z } from "zod";
import type { Db } from "../db/client";
import { asks, automations, factories, factoryRuns, factoryRunSteps, messages, projectAsks, projects, sessions, tasks, type FactoryStep } from "../db/schema";
import { QUOTED_SOURCES, quoteData } from "../prompt/quote";
import { readReview } from "../tasks/expert-review";
import { EXPERT_CHOICES, expertCalled, expertName } from "./experts";
import type { OwnExperts } from "./own-experts";
import type { OwnThreads } from "./goals";
import type { ChatTool } from "./replies";
import type { SessionStore } from "./store";

/**
 * A factory: steps a project repeats (agent roles canvas, approved by Sean 2026-12-29). Each step is a normal thread
 * with an expert in charge, or a stop for the person. Warpcore moves a run from one step to the next, never a model, and
 * keeps what each step was given and made. So a run asked for twice does only what isn't done, or is now given something else.
 */

const NAME_CHARS = 80;
const WORDS_CHARS = 8_000;
/** Of what an earlier step made, for the ones after it. */
const RESULT_CHARS = 6_000;
/** Times the Checker sends something back before it's the person's to decide. */
export const MAX_SENT_BACK = 2;
/** Things a factory works on at the same time. One that waits for the person leaves its place to the next. */
export const AT_ONCE = 3;
const LISTED_RUNS = MAX_FACTORY_THINGS;

export const FACTORIES_RULE = [
  "This project has factories: steps it repeats, listed under \"this project's factories\". When the person asks for something one of them makes, use run_factory instead of start_thread. If it doesn't fit what this project is for, ask them first.",
  "Warpcore moves a run from step to step by itself. Never start a step, do its work here, or say one is done before the list does. The person sees the steps, so don't repeat them.",
  "When a run stops for the person, say in a sentence or two what came back. The choice shows on the run, so don't ask it again. When the run is done, say what they have now. When one stopped at its time limit, say so, and that Go on gives it more.",
  "Asked for several things, give them all in one call, each on its own. Warpcore starts a few at a time, and the rest by themselves.",
].join(" ");

/** Things made the same way before the person is offered a factory for it. */
const TIMES_THE_SAME = 3;
export const SAME_WAY_RULE = `The last ${TIMES_THE_SAME} things here were made the same way, listed under "made the same way". Say what came back first. Then say in one short sentence that it's the third made the same way, and call make_factory once with exactly those steps, in that order and no others, so the person can keep them. Write each step for any such thing, not only these three. If the three have nothing else in common, don't call it.`;

const CHECK_WORDS = "Begin with one line that is only PASS or only FIX. FIX is for a real problem: something wrong, missing, or not what was asked, and never a matter of taste. After FIX, list each problem in a line of its own, with what would put it right. After PASS, say in a sentence or two what you tried and what you couldn't check.";

const StepArgs = z.object({ who: z.string().trim().min(1).max(100), title: z.string().trim().min(1).max(500), instructions: z.string().trim().max(20_000).nullish(), repo: z.string().trim().max(2048).nullish() });
const MakeArgs = z.object({ name: z.string().trim().min(1).max(200), steps: z.array(StepArgs).min(1).max(30) });
const ThingArgs = z.object({ subject: z.string().trim().min(1).max(500), instructions: z.string().trim().min(1).max(20_000), changes: z.string().trim().max(20_000).nullish() });
const RunArgs = z.object({ factory: z.string().trim().min(1).max(200), things: z.array(ThingArgs).min(1).max(50) });
const argsIn = <T>(shape: z.ZodType<T>, text: string): T | null => {
  try {
    return shape.safeParse(JSON.parse(text || "{}")).data ?? null;
  } catch {
    return null;
  }
};
const refused = (reason: string) => JSON.stringify({ done: false, reason });
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const whoCalled = (said: string, own: readonly OwnExpert[]) => (/^(you|the )?(person|you|user|human)?$/i.test(said) ? PERSON_STEP : expertCalled(said, own));

/** The choices the one before a person's step wrote for them, on a last line of its own. */
export function choicesIn(result: string | null): string[] {
  const line = result?.trim().split("\n").at(-1)?.replace(/[*_`]/g, "").trim() ?? "";
  const list = (/^choices:\s*(.+)$/i.exec(line)?.[1] ?? "").split("|").map((it) => it.trim()).filter(Boolean);
  const own = [...new Set(list)];
  return own.length >= 2 && own.length <= 5 && own.every((it) => it.length <= 60) ? own : [GO_ON];
}

/** What a step came to, as the person reads it: its choices are buttons, so not their line too. */
const readable = (result: string | null) => (result && choicesIn(result).length > 1 ? result.trim().split("\n").slice(0, -1).join("\n").replace(/\s*(\n-{3,}\s*)?$/, "") : result);

/** Told of one step's end, a model may hurry the next one along itself: that one starts by itself. */
export async function stepToCome(db: Db, chatId: string, told: string[]): Promise<string | null> {
  if (told.length === 0) return null;
  const rows = await db
    .select({ threadId: factoryRunSteps.threadId })
    .from(factoryRunSteps)
    .innerJoin(factoryRuns, eq(factoryRuns.id, factoryRunSteps.runId))
    .where(and(eq(factoryRuns.sessionId, chatId), eq(factoryRuns.state, "working"), inArray(factoryRunSteps.threadId, told)));
  return told.every((id) => rows.some((it) => it.threadId === id)) ? "The factory starts its next step by itself. Only tell the person what came back." : null;
}

type FactoryRow = typeof factories.$inferSelect;
type Run = typeof factoryRuns.$inferSelect;
type Step = typeof factoryRunSteps.$inferSelect;
/** Why these steps can't be a factory, or null. */
const wrongOrder = (steps: { who: string }[]) => (steps[0]!.who === PERSON_STEP || steps[0]!.who === "checker" ? "The first step has to make something, so give it to another expert." : null);
const isMaker = (it: Step) => it.step.who !== PERSON_STEP && it.step.who !== "checker";
const nameOf = (who: string, own: readonly OwnExpert[]) => (who === PERSON_STEP ? "The person" : (expertName(who, own) ?? "General"));

export function createFactories(db: Db, store: SessionStore, threads: OwnThreads, chatOf: (ownerSub: string, projectId: string) => Promise<string | null>, experts: Pick<OwnExperts, "list">) {
  /** One thing at a time for each run, so nothing is started twice. */
  const turns = new Map<string, Promise<unknown>>();
  function inTurn<T>(id: string, run: () => Promise<T>): Promise<T> {
    const mine = (turns.get(id) ?? Promise.resolve()).then(run, run);
    const kept = mine.catch(() => undefined).finally(() => turns.get(id) === kept && turns.delete(id));
    turns.set(id, kept);
    return mine;
  }

  const findRun = async (ownerSub: string, id: string): Promise<Run | null> => (await db.select().from(factoryRuns).where(and(eq(factoryRuns.id, id), eq(factoryRuns.ownerSub, ownerSub))))[0] ?? null;
  const setRun = (id: string, change: Partial<Run>) => db.update(factoryRuns).set({ ...change, updatedAt: sql`now()` }).where(eq(factoryRuns.id, id));
  const stepsOf = (runId: string) => db.select().from(factoryRunSteps).where(eq(factoryRunSteps.runId, runId)).orderBy(asc(factoryRunSteps.position));
  const setStep = (id: string, change: Partial<Step>) => db.update(factoryRunSteps).set(change).where(eq(factoryRunSteps.id, id));

  /** How a step's thread stands on what this chat last asked of it. Null: it's gone. */
  async function standing(run: Run, step: Step) {
    if (!step.threadId) return null;
    const [ask] = await db.select().from(asks).where(and(eq(asks.toSessionId, step.threadId), eq(asks.fromSessionId, run.sessionId))).orderBy(desc(asks.createdAt)).limit(1);
    return ask ?? null;
  }

  /** How long a run's threads have worked, in ms. In a repo, the agent's own time. Elsewhere, from each thing said to its answer. */
  async function worked(runId: string): Promise<number> {
    const of = db.select({ id: factoryRunSteps.threadId }).from(factoryRunSteps).where(and(eq(factoryRunSteps.runId, runId), isNotNull(factoryRunSteps.threadId)));
    const said = db
      .select({ role: messages.role, took: sql<number>`extract(epoch from ${messages.createdAt} - lag(${messages.createdAt}) over (partition by ${messages.sessionId} order by ${messages.seq})) * 1000`.as("took") })
      .from(messages)
      .innerJoin(sessions, and(eq(sessions.id, messages.sessionId), isNull(sessions.repoRemote)))
      .where(inArray(messages.sessionId, of))
      .as("said");
    const [[repo], [chat]] = await Promise.all([
      db.select({ ms: sql<string | null>`sum(${tasks.ranMs})` }).from(tasks).where(inArray(tasks.sessionId, of)),
      db.select({ ms: sql<string | null>`sum(${said.took})` }).from(said).where(eq(said.role, "assistant")),
    ]);
    return Math.round(Number(repo?.ms ?? 0) + Number(chat?.ms ?? 0));
  }
  /** Looked at between steps: one that has begun is let finish, so nothing is left half made. */
  async function overLimit(run: Run): Promise<boolean> {
    const [it] = await db.select({ minutes: factories.limitMinutes }).from(factories).where(eq(factories.id, run.factoryId));
    return it?.minutes != null && (await worked(run.id)) - run.workedBefore >= it.minutes * 60_000;
  }

  const markOf = (run: Run, step: Step, before: Step[]) =>
    createHash("sha256").update(JSON.stringify([step.step.who, step.step.title, step.step.words, step.step.repo, run.subject, run.words, before.map((it) => it.result)])).digest("hex");

  async function wordsFor(run: Run, name: string, step: Step, all: Step[]): Promise<string> {
    const added = await experts.list(run.ownerSub);
    const before = all.filter((it) => it.position < step.position);
    const next = all.find((it) => it.position === step.position + 1)?.step;
    const checks = step.step.who === "checker";
    return [
      step.step.words || step.step.title,
      `This is for: ${run.subject}\n${run.words}`,
      ...before.map((it) => (it.step.who === PERSON_STEP ? `At "${it.step.title}", the person decided: ${it.result ?? GO_ON}` : quoteData(`${QUOTED_SOURCES.thread} ${nameOf(it.step.who, added)}, ${it.step.title}`, (it.result ?? "Done.").slice(0, RESULT_CHARS)))),
      `It's step ${step.position + 1} of ${all.length} in "${name}". Do only this step, "${step.step.title}".`,
      checks
        ? CHECK_WORDS
        : next?.who === PERSON_STEP
          ? `After this the person decides: "${next.title}". They see only your last message, so put in it what they need for that. If they have to pick one of several, make the very last line "Choices: " and two to five short names with | between them. Don't ask them yourself.`
          : next
            ? `${nameOf(next.who, added)} goes on with it and sees only your last message, so put in it all they need.`
            : "The person gets your last message, so put what you made in it.",
    ].join("\n\n");
  }

  const nameIn = async (run: Run) => (await db.select({ name: factories.name }).from(factories).where(eq(factories.id, run.factoryId)))[0]?.name ?? "";

  /** Puts words in a step's thread, or opens one. Whether it's under way: when not, the step says why. */
  async function give(run: Run, step: Step, words: string, identity: Identity | null, change: Partial<Step> = {}): Promise<boolean> {
    const chat = await store.get(run.ownerSub, run.sessionId);
    if (!chat) {
      await setStep(step.id, { state: "failed", result: "The chat that runs this is gone." });
      return false;
    }
    await setStep(step.id, { state: "working", result: null, ...change });
    // It had waited for the person, and goes on.
    if (run.forAskId) await db.update(projectAsks).set({ state: "working", updatedAt: sql`now()` }).where(and(eq(projectAsks.id, run.forAskId), eq(projectAsks.state, "needs_you")));
    const thread = step.threadId ? await store.get(run.ownerSub, step.threadId) : null;
    let reason: string | null;
    if (thread) reason = await threads.say(run.ownerSub, chat, thread.id, words, run.alias, identity, run.forAskId);
    else {
      const made = await threads.open(run.ownerSub, chat, { title: `${step.step.title}: ${run.subject}`.slice(0, NAME_CHARS), words, expert: step.step.who, repo: step.step.repo, alias: run.alias, identity, forAskId: run.forAskId });
      if ("id" in made) await setStep(step.id, { threadId: made.id });
      reason = "id" in made ? null : made.reason;
    }
    if (reason) await setStep(step.id, { state: "failed", result: reason });
    return reason === null;
  }

  /** What a thread came to is the next step's to use, so the chat needn't hear of it. */
  const hush = async (run: Run, threadId: string | null) => {
    if (threadId) await db.update(asks).set({ toldAt: sql`now()` }).where(and(eq(asks.fromSessionId, run.sessionId), eq(asks.toSessionId, threadId), isNull(asks.toldAt), ne(asks.state, "working"), ne(asks.state, "needs_you")));
  };

  /** Back to whoever made it. Everything after that step is looked at again once it hands on something new. */
  async function sendBack(run: Run, step: Step, all: Step[], words: string, identity: Identity | null): Promise<boolean> {
    const before = all.filter((it) => it.position < step.position).reverse();
    const maker = before.find(isMaker) ?? before.find((it) => it.step.who !== PERSON_STEP);
    if (!maker) return false;
    await setStep(step.id, { state: "waiting", result: null, given: null });
    return give(run, maker, `${words}\n\nThen hand on the whole thing again, not only what changed.`, identity);
  }

  /** Takes a run as far as it goes by itself. Safe to call at any time. */
  async function bringUp(runId: string, identity: Identity | null): Promise<void> {
    const [run] = await db.select().from(factoryRuns).where(eq(factoryRuns.id, runId));
    if (run?.state !== "working") return;
    const name = await nameIn(run);
    let last: string | null = null;
    // Each step is read afresh: the one before may just have changed.
    for (let at = 0; ; at++) {
      const all = await stepsOf(runId);
      const step = all[at];
      if (!step) return void (await setRun(runId, { state: "done" }));
      const before = all.slice(0, at);
      const given = markOf(run, step, before);
      if (step.state === "working") {
        const now = await standing(run, step);
        if (now?.state === "working" || now?.state === "needs_you") return;
        if (now?.state !== "done") return void (await setStep(step.id, now ? { state: now.state === "stopped" ? "stopped" : "failed", result: now.words } : { state: "failed", result: "What was working on it is gone." }));
        last = step.threadId;
        if (step.step.who !== "checker") {
          await setStep(step.id, { state: "done", result: now.words ?? "Done." });
          continue;
        }
        const review = readReview(now.words ?? "");
        if (review?.passes) {
          await setStep(step.id, { state: "done", result: review.words || "Nothing wrong was found." });
          continue;
        }
        // One that says neither is the person's to read: guessing would let something wrong through.
        const found = review?.words ?? now.words ?? "The Checker said nothing.";
        if (review && run.sentBack < MAX_SENT_BACK && !(await overLimit(run))) {
          await setRun(runId, { sentBack: run.sentBack + 1 });
          if (await sendBack(run, step, all, `The Checker looked at this and sent it back. Put these right, or say why one isn't a problem:\n\n${quoteData(`${QUOTED_SOURCES.thread} Checker`, found)}`, identity)) return hush(run, last);
        }
        return void (await setStep(step.id, { state: "not_passed", result: found }));
      }
      if (step.state === "done" && step.given === given) continue;
      if (step.state === "failed" || step.state === "stopped" || step.state === "not_passed") return;
      if (step.step.who === PERSON_STEP) return void (step.given !== given && (await setStep(step.id, { state: "needs_you", given, result: null })));
      // What the last step came to isn't hushed, so the chat hears where it stopped.
      if (await overLimit(run)) return void (await setRun(runId, { state: "stopped", atLimit: true }));
      const again = step.threadId && step.given ? "What this step was given has changed. Do it again with this, and keep what still holds.\n\n" : "";
      if (await give(run, step, again + (await wordsFor(run, name, step, all)), identity, { given })) await hush(run, last);
      return;
    }
  }

  async function viewRun(run: Run): Promise<FactoryRun> {
    const [name, all] = await Promise.all([nameIn(run), stepsOf(run.id)]);
    const steps = await Promise.all(
      all.map(async (it, at): Promise<FactoryRunStep> => ({
        id: it.id,
        who: it.step.who,
        title: it.step.title,
        words: it.step.words,
        state: it.state,
        asks: it.state === "working" && (await standing(run, it))?.state === "needs_you",
        choices: it.state === "needs_you" ? choicesIn(all[at - 1]?.result ?? null) : [],
        result: readable(it.result),
        threadId: it.threadId,
      })),
    );
    return { id: run.id, factoryId: run.factoryId, sessionId: run.sessionId, name, subject: run.subject, state: run.state, atLimit: run.atLimit, steps };
  }
  const viewFactory = (it: FactoryRow): Factory => ({ id: it.id, projectId: it.projectId, name: it.name, state: it.state, steps: it.steps.map(({ id, who, title, words }) => ({ id, who, title, words })), limitMinutes: it.limitMinutes });
  const shown = async (ownerSub: string, id: string) => {
    const run = await findRun(ownerSub, id);
    return run && viewRun(run);
  };

  const home = async (ownerSub: string, sessionId: string) => {
    const chat = await store.get(ownerSub, sessionId);
    const [project] = chat?.projectId ? await db.select().from(projects).where(and(eq(projects.id, chat.projectId), eq(projects.ownerSub, ownerSub))) : [];
    return chat && project && !project.unsorted ? { chat, project } : null;
  };
  const keptIn = (projectId: string) => db.select().from(factories).where(and(eq(factories.projectId, projectId), eq(factories.state, "kept"))).orderBy(asc(factories.createdAt));
  const inProjectChat = (session: Session) => session.kind === "project_chat" && session.projectId !== null;

  /** The threads of the last things this chat had made, when each went through the same experts in the same order. Counted, never judged by a model. Offered once: only what came after its last factory counts. */
  async function sameWay(chatId: string): Promise<{ who: string; titles: string[] }[] | null> {
    const [last] = await db.select({ at: factories.createdAt }).from(factories).where(eq(factories.sessionId, chatId)).orderBy(desc(factories.createdAt)).limit(1);
    const rows = await db
      .select({ id: asks.toSessionId, state: asks.state, forAskId: asks.forAskId, who: sessions.expert, title: sessions.title, at: sessions.createdAt, inRun: factoryRunSteps.id })
      .from(asks)
      .innerJoin(sessions, eq(sessions.id, asks.toSessionId))
      .leftJoin(factoryRunSteps, eq(factoryRunSteps.threadId, asks.toSessionId))
      .where(and(eq(asks.fromSessionId, chatId), last && gt(sessions.createdAt, last.at)))
      .orderBy(asc(sessions.createdAt), asc(asks.createdAt));
    // Asked more than once, a thread is one step, and stands where its last ask does.
    const own = [...new Map(rows.filter((it) => !it.inRun && !it.forAskId).map((it) => [it.id, it])).values()];
    for (let size = 2; size <= MAX_FACTORY_STEPS && size * TIMES_THE_SAME <= own.length; size++) {
      const recent = own.slice(-size * TIMES_THE_SAME);
      const steps = recent.slice(0, size).map((it, at) => ({ who: it.who ?? "general", titles: recent.filter((_, n) => n % size === at).map((one) => one.title ?? "") }));
      const alike = recent.every((it, at) => it.state === "done" && (it.who ?? "general") === steps[at % size]!.who);
      if (alike && new Set(steps.map((it) => it.who)).size > 1 && !wrongOrder(steps)) return steps;
    }
    return null;
  }

  const make: ChatTool = {
    name: FACTORY_TOOL,
    description: [
      "Draft a factory: steps this project will repeat, each done by an expert, with stops where the person decides. The person sees the steps and keeps them with one press.",
      "Use it only when they ask for a factory, or to do something the same way every time. To change one they have, draft it whole under the same name.",
      "Before calling it, say one short sentence. Don't write the steps out: they show under your message.",
    ].join(" "),
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "What it makes, in one to four plain words, such as \"New screen\" or \"Release notes\"." },
        steps: {
          type: "array",
          minItems: 2,
          maxItems: MAX_FACTORY_STEPS,
          description: "In order. An expert goes first. Add a Checker after the last one that makes something, and a stop only where the person said they want to decide or read.",
          items: {
            type: "object",
            properties: {
              who: { type: "string", description: `Who does it: ${EXPERT_CHOICES}; ${PERSON_STEP}: the person decides or reads. Or the name of an expert the person added, when it's listed and fits better.` },
              title: { type: "string", description: "The step in two to six plain words, starting with a verb. For the person's: what they decide, such as \"Choose the design\"." },
              instructions: { type: "string", description: "What to do every time, whatever it's for. Leave out what's only about one case. Empty for the person's." },
              repo: { type: "string", description: "Only when the step changes files in a repo: its https address." },
            },
            required: ["who", "title", "instructions"],
          },
        },
      },
      required: ["name", "steps"],
    },
    allowed: inProjectChat,
    written: true,
    keepCall: (text) => argsIn(MakeArgs, text) !== null,
    async run(text, call) {
      const args = argsIn(MakeArgs, text);
      if (!args) return refused("Give the factory a name, and each step who does it and a title.");
      const from = await home(call.ownerSub, call.sessionId);
      if (!from || !call.reply?.keep) return refused("A factory can't be made from here.");
      const added = await experts.list(call.ownerSub);
      const seen = call.reply.telling ? await sameWay(from.chat.id) : null;
      if (call.reply.forAsk || (call.reply.telling && !seen)) return refused("The person hasn't asked for a factory here.");
      // Unasked, it's what was done and nothing made up. A stop is the person's to add.
      if (seen) {
        args.steps = args.steps.filter((it) => whoCalled(it.who, added) !== PERSON_STEP);
        if (args.steps.map((it) => whoCalled(it.who, added)).join() !== seen.map((it) => it.who).join()) return refused(`Give exactly these steps, in this order: ${seen.map((it) => (expertName(it.who, added) ?? it.who)).join(", ")}.`);
      }
      if (args.steps.length < 2 || args.steps.length > MAX_FACTORY_STEPS) return refused(`A factory has 2 to ${MAX_FACTORY_STEPS} steps.`);
      const steps: FactoryStep[] = [];
      for (const it of args.steps) {
        const who = whoCalled(it.who, added);
        if (!who) return refused(`There's no expert called ${it.who}. These can do a step: ${EXPERT_CHOICES}; ${PERSON_STEP}: the person.`);
        const repo: TaskRepo | string | null = it.repo && who !== PERSON_STEP ? await threads.repoCalled(call.ownerSub, from.chat, it.repo) : null;
        if (typeof repo === "string") return refused(repo);
        steps.push({ id: randomUUID(), who, title: it.title.slice(0, NAME_CHARS), words: (it.instructions ?? "").slice(0, WORDS_CHARS), repo });
      }
      const wrong = wrongOrder(steps);
      if (wrong) return refused(wrong);
      const name = args.name.slice(0, NAME_CHARS);
      const made = await db.transaction(async (tx) => {
        // One draft waits for the person at a time: a new one takes the last one's place.
        await tx.update(factories).set({ state: "declined", updatedAt: sql`now()` }).where(and(eq(factories.sessionId, from.chat.id), eq(factories.state, "draft")));
        return (await tx.insert(factories).values({ ownerSub: call.ownerSub, projectId: from.project.id, sessionId: from.chat.id, name, steps }).returning({ id: factories.id }))[0]!;
      });
      call.reply.keep(JSON.stringify({ factory: made.id, name }));
      return JSON.stringify({ drafted: true, next: "The person sees the steps under your message and decides whether to keep them. Stop here: don't run it, and don't ask them about it." });
    },
  };

  const run: ChatTool = {
    name: FACTORY_RUN_TOOL,
    description: "Run one of this project's factories for what the person asked for, one thing or several. The steps start by themselves, one after the other. Asked for the same thing again, it keeps what's finished and does only the rest. Before calling it, say in one short sentence what you're making and with which factory.",
    parameters: {
      type: "object",
      properties: {
        factory: { type: "string", description: "Its name, from the list." },
        things: {
          type: "array",
          minItems: 1,
          maxItems: MAX_FACTORY_THINGS,
          description: "Each thing to make, on its own. Three screens are three things.",
          items: {
            type: "object",
            properties: {
              subject: { type: "string", description: "The one thing, in one to five plain words, such as \"Export\". For something it made or began before, the same words as on the list." },
              instructions: { type: "string", description: "What the person wants for this one, complete, in their own words. Leave nothing out: each step sees only this and what earlier steps made." },
              changes: { type: "string", description: "Only for something it made before that the person now wants different: what's different." },
            },
            required: ["subject", "instructions"],
          },
        },
      },
      required: ["factory", "things"],
    },
    allowed: inProjectChat,
    written: true,
    keepCall: (text) => argsIn(RunArgs, text) !== null,
    async run(text, call) {
      const args = argsIn(RunArgs, text);
      if (!args) return refused("Give the factory's name, and each thing to make with what the person wants for it.");
      if (args.things.length > MAX_FACTORY_THINGS) return refused(`Up to ${MAX_FACTORY_THINGS} things at a time. Ask the person which come first.`);
      const from = await home(call.ownerSub, call.sessionId);
      if (!from || !call.reply?.keep) return refused("A factory can't be run from here.");
      const list = await keptIn(from.project.id);
      const factory = list.find((it) => same(it.name, args.factory));
      if (!factory) return refused(list.length ? `There's no factory called ${args.factory}. These are: ${list.map((it) => it.name).join(", ")}.` : "This project has no factories. Use start_thread.");
      const { keep, alias, telling, forAsk = null } = call.reply;
      const things = args.things.map((it) => ({ ...it, subject: it.subject.slice(0, NAME_CHARS) })).filter((it, at, all) => all.findIndex((one) => same(one.subject, it.subject)) === at);
      return inTurn(factory.id, async () => {
        const runs = await db.select().from(factoryRuns).where(eq(factoryRuns.factoryId, factory.id)).orderBy(desc(factoryRuns.createdAt));
        const had = things.map((it) => runs.find((one) => same(one.subject, it.subject)));
        // Told that a run ended, a model may run it over again.
        if (telling && had.some(Boolean)) return refused("That has been through the factory already. Only tell the person what came of it.");
        const going = had.flatMap((it) => (it && isGoing(it) ? [it.subject] : []));
        if (going.length === things.length) return refused("That's already under way. Its steps start by themselves.");
        const ids: string[] = [];
        for (const [at, it] of things.entries()) {
          const before = had[at];
          if (before && isGoing(before)) continue;
          if (before) {
            if (it.changes) await setRun(before.id, { words: `${before.words}\n\nChanged since: ${it.changes}`.slice(-WORDS_CHARS) });
            await lineUp(before.id, factory, forAsk);
            ids.push(before.id);
          } else {
            ids.push(await newRun(factory, from.chat.id, it, alias, at, forAsk));
          }
        }
        await startNext(factory.id, call.identity);
        keep!(JSON.stringify({ run: ids.join(","), name: factory.name }));
        const now = await Promise.all(ids.map((id) => findRun(call.ownerSub, id)));
        const unchanged = now.flatMap((it) => (it?.state === "done" ? [it.subject] : []));
        const kept = [going.length && `Already under way, so left alone: ${going.join(", ")}.`, unchanged.length && `Nothing has changed since these were made, so they were kept: ${unchanged.join(", ")}.`].filter(Boolean).join(" ");
        if (unchanged.length === ids.length) return JSON.stringify({ done: true, next: `${kept} Tell the person so, and that they can say what should be different.` });
        return JSON.stringify({ running: true, ...(kept && { kept }), next: "The steps start by themselves, and the person sees them under your message. Say no more than that it's under way." });
      });
    },
  };

  /** In the order they were asked for, which is the order they start in. */
  const newRun = (factory: FactoryRow, sessionId: string, it: { subject: string; instructions: string }, alias: string, at: number, forAskId: string | null = null): Promise<string> =>
    db.transaction(async (tx) => {
      const [made] = await tx.insert(factoryRuns).values({ ownerSub: factory.ownerSub, factoryId: factory.id, sessionId, subject: it.subject, words: it.instructions.slice(0, WORDS_CHARS), alias, forAskId, state: "waiting", createdAt: new Date(Date.now() + at) }).returning({ id: factoryRuns.id });
      await tx.insert(factoryRunSteps).values(factory.steps.map((step, position) => ({ runId: made!.id, position, step })));
      return made!.id;
    });
  const isGoing = (it: Run) => it.state === "working" || it.state === "waiting";

  /** Puts a run that ended back in line: what's finished stays unless it's now given something else, and the rest is done. */
  const lineUp = (id: string, factory: FactoryRow, forAskId: string | null): Promise<void> =>
    inTurn(id, async () => {
      const had = await stepsOf(id);
      const gone = had.filter((it) => !factory.steps.some((step) => step.id === it.step.id)).map((it) => it.id);
      const workedBefore = await worked(id);
      await db.transaction(async (tx) => {
        if (gone.length) await tx.delete(factoryRunSteps).where(inArray(factoryRunSteps.id, gone));
        for (const [position, step] of factory.steps.entries()) {
          const row = had.find((it) => it.step.id === step.id);
          if (row) await tx.update(factoryRunSteps).set({ position, step, ...(row.state !== "done" && { state: "waiting" as const, given: null, result: null }) }).where(eq(factoryRunSteps.id, row.id));
          else await tx.insert(factoryRunSteps).values({ runId: id, position, step });
        }
        await tx.update(factoryRuns).set({ state: "waiting", sentBack: 0, atLimit: false, workedBefore, forAskId, updatedAt: sql`now()` }).where(eq(factoryRuns.id, id));
      });
    });

  /** Starts what waits in line, first come first, while there's a place. Safe to call at any time. */
  async function startNext(factoryId: string, identity: Identity | null): Promise<void> {
    const line = `next ${factoryId}`;
    // Called from inside its own turn, or beside another: that one looks again before it ends, or this comes after.
    const busy = turns.has(line);
    const turn = inTurn(line, async () => {
      for (;;) {
        const [next] = await db.select({ id: factoryRuns.id }).from(factoryRuns).where(and(eq(factoryRuns.factoryId, factoryId), eq(factoryRuns.state, "waiting"))).orderBy(asc(factoryRuns.createdAt)).limit(1);
        if (!next) return;
        const working = await db
          .selectDistinct({ id: factoryRuns.id })
          .from(factoryRuns)
          .innerJoin(factoryRunSteps, eq(factoryRunSteps.runId, factoryRuns.id))
          .where(and(eq(factoryRuns.factoryId, factoryId), eq(factoryRuns.state, "working"), eq(factoryRunSteps.state, "working")));
        if (working.length >= AT_ONCE) return;
        await inTurn(next.id, async () => {
          // Stopped while it waited: it stays so.
          const [mine] = await db.update(factoryRuns).set({ state: "working", updatedAt: sql`now()` }).where(and(eq(factoryRuns.id, next.id), eq(factoryRuns.state, "waiting"))).returning({ id: factoryRuns.id });
          if (mine) await bringUp(next.id, identity);
        });
      }
    });
    if (busy) void turn.catch(() => undefined);
    else await turn;
  }

  /** The person's say on one step of a run that's under way. */
  const onStep = async (ownerSub: string, id: string, stepId: string, states: FactoryStepState[], act: (run: Run, step: Step, all: Step[]) => Promise<unknown>): Promise<FactoryRun | null | "gone"> => {
    const it = await findRun(ownerSub, id);
    if (!it) return null;
    const after = await inTurn(id, async () => {
      const now = await findRun(ownerSub, id);
      const all = await stepsOf(id);
      const step = all.find((it) => it.id === stepId);
      if (!now || !step) return null;
      if (now.state !== "working" || !states.includes(step.state)) return "gone";
      // They've looked at it, so the Checker may send it back again.
      await setRun(id, { sentBack: 0 });
      await act({ ...now, sentBack: 0 }, step, all);
      return shown(ownerSub, id);
    });
    await startNext(it.factoryId, null);
    return after;
  };

  return {
    tools: [make, run],

    /** What a chat drafted and what it runs, oldest first. Null: it isn't theirs. */
    async list(ownerSub: string, sessionId: string): Promise<{ factories: Factory[]; runs: FactoryRun[] } | null> {
      if (!(await store.get(ownerSub, sessionId))) return null;
      const [drafted, runs] = await Promise.all([
        db.select().from(factories).where(and(eq(factories.ownerSub, ownerSub), eq(factories.sessionId, sessionId))).orderBy(desc(factories.createdAt)).limit(50),
        db.select().from(factoryRuns).where(and(eq(factoryRuns.ownerSub, ownerSub), eq(factoryRuns.sessionId, sessionId))).orderBy(desc(factoryRuns.createdAt)).limit(50),
      ]);
      return { factories: drafted.reverse().map(viewFactory), runs: await Promise.all(runs.reverse().map(viewRun)) };
    },

    /** The person keeps a draft. One with the same name has its place taken, and what it made goes with it. */
    async keep(ownerSub: string, id: string): Promise<Factory | null | "gone"> {
      const [draft] = await db.select().from(factories).where(and(eq(factories.id, id), eq(factories.ownerSub, ownerSub)));
      if (!draft) return null;
      return inTurn(draft.projectId, async () => {
        const old = (await keptIn(draft.projectId)).find((it) => same(it.name, draft.name));
        // A step that's still the same keeps its id, so what runs made with it still counts.
        const left = [...(old?.steps ?? [])];
        const steps = draft.steps.map((step) => {
          const at = left.findIndex((it) => it.who === step.who && same(it.title, step.title));
          return at < 0 ? step : { ...step, id: left.splice(at, 1)[0]!.id };
        });
        return db.transaction(async (tx) => {
          const [kept] = await tx.update(factories).set({ state: "kept", steps, limitMinutes: old?.limitMinutes ?? null, updatedAt: sql`now()` }).where(and(eq(factories.id, id), eq(factories.state, "draft"))).returning();
          if (!kept) return "gone" as const;
          if (old) {
            await tx.update(factoryRuns).set({ factoryId: id }).where(eq(factoryRuns.factoryId, old.id));
            await tx.update(automations).set({ factoryId: id }).where(eq(automations.factoryId, old.id));
            await tx.update(factories).set({ state: "replaced", updatedAt: sql`now()` }).where(eq(factories.id, old.id));
          }
          return viewFactory(kept);
        });
      });
    },
    /** The ones a project keeps, oldest first. Null: it isn't theirs. */
    async ofProject(ownerSub: string, projectId: string): Promise<Factory[] | null> {
      const [project] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.ownerSub, ownerSub)));
      return project ? (await keptIn(projectId)).map(viewFactory) : null;
    },

    /** One run by itself, for an automation the person has said yes to. Each day's is a thing of its own, and none starts while the last goes on. */
    async startFor(ownerSub: string, id: string, it: { title: string; words: string; timeZone: string; alias: string }): Promise<{ sessionId: string } | "going" | "gone"> {
      const [factory] = await db.select().from(factories).where(and(eq(factories.id, id), eq(factories.ownerSub, ownerSub), eq(factories.state, "kept")));
      const chatId = factory && (await chatOf(ownerSub, factory.projectId));
      if (!factory || !chatId) return "gone";
      const about = `${it.title.slice(0, NAME_CHARS - 30).trim()}, `;
      const made = await inTurn(factory.id, async () => {
        const runs = await db.select().from(factoryRuns).where(eq(factoryRuns.factoryId, factory.id));
        if (runs.some((run) => isGoing(run) && run.subject.startsWith(about))) return null;
        const now = new Date();
        const day = about + now.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: it.timeZone });
        const subject = runs.some((run) => same(run.subject, day)) ? `${day}, ${now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: it.timeZone })}` : day;
        return newRun(factory, chatId, { subject, instructions: it.words }, it.alias, 0);
      });
      if (!made) return "going";
      // As the chat's own call would leave it, so its card and its questions show there.
      await store.append(ownerSub, chatId, { role: "assistant", content: `It's time for ${it.title}.`, toolCalls: [{ id: `auto_${made}`, name: FACTORY_RUN_TOOL, arguments: JSON.stringify({ run: made, name: factory.name }) }] });
      await startNext(factory.id, null);
      return { sessionId: chatId };
    },

    /** The person's own changes. A run under way goes on with the steps it began with. */
    async save(ownerSub: string, id: string, to: SaveFactoryRequest): Promise<Factory | null | "gone" | { wrong: string }> {
      const [found] = await db.select().from(factories).where(and(eq(factories.id, id), eq(factories.ownerSub, ownerSub)));
      if (!found) return null;
      return inTurn(found.projectId, async () => {
        if ((await keptIn(found.projectId)).some((it) => it.id !== id && same(it.name, to.name))) return { wrong: "Another factory here has that name." };
        const [now] = await db.select().from(factories).where(eq(factories.id, id));
        if (!now || (now.state !== "kept" && now.state !== "removed")) return "gone";
        const added = await experts.list(ownerSub);
        if (to.steps.some((it) => it.who !== PERSON_STEP && !expertName(it.who, added))) return { wrong: "One of the steps has nobody to do it." };
        const wrong = wrongOrder(to.steps);
        if (wrong) return { wrong };
        const left = [...now.steps];
        const steps = to.steps.map((it): FactoryStep => {
          const at = left.findIndex((one) => one.id === it.id);
          const had = at < 0 ? null : left.splice(at, 1)[0]!;
          return { id: had?.id ?? randomUUID(), who: it.who, title: it.title, words: it.words, repo: it.who === PERSON_STEP ? null : (had?.repo ?? null) };
        });
        const [saved] = await db.update(factories).set({ state: "kept", name: to.name, steps, ...(to.limitMinutes !== undefined && { limitMinutes: to.limitMinutes }), updatedAt: sql`now()` }).where(eq(factories.id, id)).returning();
        return viewFactory(saved!);
      });
    },

    /** It can't be run any more. What it made stays, and so does a run under way. */
    async remove(ownerSub: string, id: string): Promise<Factory | null | "gone"> {
      const mine = and(eq(factories.id, id), eq(factories.ownerSub, ownerSub));
      if (!(await db.select({ id: factories.id }).from(factories).where(mine))[0]) return null;
      const [it] = await db.update(factories).set({ state: "removed", updatedAt: sql`now()` }).where(and(mine, eq(factories.state, "kept"))).returning();
      return it ? viewFactory(it) : "gone";
    },

    async decline(ownerSub: string, id: string): Promise<Factory | null | "gone"> {
      const mine = and(eq(factories.id, id), eq(factories.ownerSub, ownerSub));
      if (!(await db.select({ id: factories.id }).from(factories).where(mine))[0]) return null;
      const [it] = await db.update(factories).set({ state: "declined", updatedAt: sql`now()` }).where(and(mine, eq(factories.state, "draft"))).returning();
      return it ? viewFactory(it) : "gone";
    },

    /** What's under way stops, and nothing more starts. What's made stays. */
    async stop(ownerSub: string, id: string): Promise<FactoryRun | null | "gone"> {
      const it = await findRun(ownerSub, id);
      if (!it) return null;
      const after = await inTurn(id, async () => {
        const [now] = await db.update(factoryRuns).set({ state: "stopped", updatedAt: sql`now()` }).where(and(eq(factoryRuns.id, id), inArray(factoryRuns.state, ["working", "waiting"]))).returning();
        if (!now) return "gone";
        const going = (await stepsOf(id)).filter((it) => it.state === "working" || it.state === "needs_you");
        for (const it of going) await setStep(it.id, it.state === "working" ? { state: "stopped" } : { state: "waiting", given: null });
        const own = going.flatMap((it) => (it.state === "working" && it.threadId) || []);
        if (own.length) await threads.stop(ownerSub, now.sessionId, own);
        return shown(ownerSub, id);
      });
      await startNext(it.factoryId, null);
      return after;
    },

    /** Those made for what another project asked, when that's taken back. */
    async stopFor(ownerSub: string, askId: string): Promise<void> {
      const mine = await db.select({ id: factoryRuns.id }).from(factoryRuns).where(and(eq(factoryRuns.ownerSub, ownerSub), eq(factoryRuns.forAskId, askId), inArray(factoryRuns.state, ["working", "waiting"]))).orderBy(desc(factoryRuns.createdAt));
      // Last first, so stopping one never starts the next.
      for (const { id } of mine) await this.stop(ownerSub, id);
    },

    /** Goes on with one that was stopped. */
    async again(ownerSub: string, id: string, identity: Identity | null): Promise<FactoryRun | null | "gone"> {
      const run = await findRun(ownerSub, id);
      if (!run) return null;
      return inTurn(run.factoryId, async () => {
        const [factory] = await db.select().from(factories).where(eq(factories.id, run.factoryId));
        if (!factory || (await findRun(ownerSub, id))?.state !== "stopped") return "gone";
        // What another project asked was settled when it stopped, so this is the person's own.
        await lineUp(id, factory, null);
        await startNext(factory.id, identity);
        return shown(ownerSub, id);
      });
    },

    /** Their own step: a choice lets it go on. Their own words go to whoever made it, who hands it on again. */
    answer: (ownerSub: string, id: string, stepId: string, said: AnswerStepRequest, identity: Identity | null) =>
      onStep(ownerSub, id, stepId, "choice" in said ? ["needs_you"] : ["needs_you", "not_passed"], async (run, step, all) => {
        if ("words" in said) return sendBack(run, step, all, `The person looked at this and said:\n\n${said.words}`, identity);
        if (!choicesIn(all[step.position - 1]?.result ?? null).includes(said.choice)) return;
        await setStep(step.id, { state: "done", result: said.choice });
        await bringUp(id, identity);
      }),

    /** A step that didn't come off, once more. For the Checker's: back to whoever made it. */
    retry: (ownerSub: string, id: string, stepId: string, identity: Identity | null) =>
      onStep(ownerSub, id, stepId, ["failed", "stopped", "not_passed"], async (run, step, all) => {
        if (step.state === "not_passed") return sendBack(run, step, all, `The Checker still finds this, and the person wants another try:\n\n${quoteData(`${QUOTED_SOURCES.thread} Checker`, step.result ?? "")}`, identity);
        await setStep(step.id, { state: "waiting", given: null, result: null });
        await bringUp(id, identity);
      }),

    /** The person takes it as it is, whatever the Checker found. */
    take: (ownerSub: string, id: string, stepId: string, identity: Identity | null) =>
      onStep(ownerSub, id, stepId, ["not_passed"], async (_run, step) => {
        await setStep(step.id, { state: "done", result: `The person took it as it is. The Checker had found:\n${step.result ?? ""}` });
        await bringUp(id, identity);
      }),

    /** Something a chat asked for has ended: its runs may go on. It never fails what told it. */
    async moved(ownerSub: string, chatId: string): Promise<void> {
      try {
        for (const { id } of await db.select({ id: factoryRuns.id }).from(factoryRuns).where(and(eq(factoryRuns.ownerSub, ownerSub), eq(factoryRuns.sessionId, chatId), eq(factoryRuns.state, "working")))) {
          // Told in the middle of a turn, which may be what's waiting for this: it comes after, and nobody waits for it.
          const busy = turns.has(id);
          const turn = inTurn(id, () => bringUp(id, null));
          if (busy) void turn.catch(() => undefined);
          else await turn;
        }
        for (const { id } of await db.selectDistinct({ id: factoryRuns.factoryId }).from(factoryRuns).where(and(eq(factoryRuns.ownerSub, ownerSub), eq(factoryRuns.sessionId, chatId), eq(factoryRuns.state, "waiting")))) await startNext(id, null);
      } catch (error) {
        console.error(`moving a factory's run on failed: ${error instanceof Error ? error.name : "unknown"}`);
      }
    },
    /** At start-up: what ended while nobody could go on with it. */
    async recover(): Promise<void> {
      for (const { ownerSub, chatId } of await db.selectDistinct({ ownerSub: factoryRuns.ownerSub, chatId: factoryRuns.sessionId }).from(factoryRuns).where(inArray(factoryRuns.state, ["working", "waiting"]))) await this.moved(ownerSub, chatId);
    },

    /** What the last things a chat had made have in common, for it to offer as a factory. Null: nothing to offer. */
    async toOffer(ownerSub: string, chatId: string): Promise<string | null> {
      const [steps, added] = await Promise.all([sameWay(chatId), experts.list(ownerSub)]);
      return steps && steps.map((it, at) => `${at + 1}. ${nameOf(it.who, added)}: ${it.titles.join("; ")}`).join("\n");
    },

    /** What a project's chat knows of its factories before it answers. Null: none. */
    async about(ownerSub: string, chat: Session): Promise<string | null> {
      if (!chat.projectId) return null;
      const added = await experts.list(ownerSub);
      const [kept, runs, drafts] = await Promise.all([
        keptIn(chat.projectId),
        db.select().from(factoryRuns).where(eq(factoryRuns.sessionId, chat.id)).orderBy(desc(factoryRuns.updatedAt)).limit(LISTED_RUNS),
        db.select().from(factories).where(and(eq(factories.sessionId, chat.id), eq(factories.state, "draft"))),
      ]);
      if (kept.length + drafts.length === 0) return null;
      const line = (it: { who: string; title: string }, at: number) => `${at + 1}. ${nameOf(it.who, added)}: ${it.title}`;
      const HOW: Record<FactoryStepState, string> = { waiting: "not started", working: "working", needs_you: "waits for the person", done: "done", failed: "couldn't finish", not_passed: "the Checker didn't pass it, waits for the person", stopped: "stopped" };
      const seen = await Promise.all(runs.map(viewRun));
      return [
        ...kept.map((it) => `${it.name}\n${it.steps.map(line).join("\n")}`),
        ...drafts.map((it) => `${it.name} (a draft: the person hasn't kept it, so it can't run)\n${it.steps.map(line).join("\n")}`),
        ...seen.map((it) => `${it.name} for ${it.subject} (${it.state === "working" ? "under way" : it.state === "waiting" ? "waits its turn" : it.atLimit ? "stopped at its time limit" : it.state})\n${it.steps.map((step, at) => `${line(step, at)} (${step.asks ? "needs the person" : HOW[step.state]})`).join("\n")}`),
      ].join("\n\n");
    },
  };
}
export type Factories = ReturnType<typeof createFactories>;
