import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { Hono } from "hono";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Factory, FactoryRun } from "@warpcore/contracts/project-asks";
import type { AccessVariables } from "../access";
import type { Db } from "../db/client";
import { scheduledFactoryRunner } from "../automations/factory-runner";
import { runAutomation } from "../automations/scheduler";
import { createAutomationStore, type AutomationRow } from "../automations/store";
import type { ChatMessage, Gateway, GatewayChunk } from "../gateway";
import { createContinue } from "../projects/continue";
import { createProjectStore } from "../projects/store";
import { choicesIn } from "./factories";
import { factoryRoutes } from "./factory-routes";
import { createReplies } from "./replies";
import { createSessionStore } from "./store";
import { createThreads } from "./threads";

const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const store = createSessionStore(db);
const projects = createProjectStore(db);
const ALICE = "alice";
beforeAll(() => migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") }));

/** Who takes 40 minutes over their step. */
let slow: string | null = null;
type Turn = { who: "chat" | "report" | "design" | "front_end" | "checker"; last: string; all: string; afterTool: string | null };
type Say = (turn: Turn) => GatewayChunk[] | Promise<GatewayChunk[]>;
const text = (words: string): GatewayChunk[] => [{ text: words }];
let nth = 0;
const call = (name: string, args: object): GatewayChunk[] => [{ toolCalls: [{ id: `c${++nth}`, name, arguments: JSON.stringify(args) }] }];
const soon = (check: () => Promise<unknown>) => vi.waitFor(check, { timeout: 5_000, interval: 15 });

const STEPS = [
  { who: "design", title: "Draw it", instructions: "Draw it with Unicron parts." },
  { who: "you", title: "Choose the design", instructions: "" },
  { who: "front_end", title: "Build it", instructions: "Build the one they chose." },
  { who: "checker", title: "Check it", instructions: "" },
];

async function setup(say: Say, steps = STEPS) {
  const turns: Turn[] = [];
  const gateway: Gateway = {
    aliases: () => [{ alias: "draft", description: "", model: "ollama_chat/m", fallback: "m" }],
    spend: async () => null,
    stream: async (_alias, messages: ChatMessage[], signal) => {
      const chunks = async function* (): AsyncGenerator<GatewayChunk> {
        if (/^(Name this|Summarise|Suggest up to)/.test(messages[0]!.content)) return yield { text: "A name" };
        const system = messages.filter((it) => it.role === "system").map((it) => it.content).join("\n");
        const afterTool = messages.at(-1)!.role === "tool" ? messages.at(-1)!.content : null;
        const who = system.includes("threads have stopped") ? "report" : system.includes("the Design expert in charge") ? "design" : system.includes("the Front end expert in charge") ? "front_end" : system.includes("You're the Checker") ? "checker" : "chat";
        const turn: Turn = { who, last: messages.filter((it) => it.role === "user").at(-1)!.content, all: messages.map((it) => it.content).join("\n"), afterTool };
        turns.push(turn);
        if (who === slow) await db.execute(sql`update messages set created_at = created_at - interval '40 minutes' where role = 'user' and content = ${turn.last}`);
        // The person's words in the project's chat decide what it calls.
        const asked = who === "chat" && !afterTool ? /^(make|run)(?: ([\w, ]+?))?(?: but (.+))?$/.exec(turn.last) : null;
        const start = who === "chat" && !afterTool ? /^start (\w+) (.+)$/.exec(turn.last) : null;
        const words = start ? call("start_thread", { title: start[2], instructions: `Make ${start[2]}.`, expert: start[1] }) : asked?.[1] === "make" ? call("make_factory", { name: "New screen", steps }) : asked ? call("run_factory", { factory: "new screen", things: (asked[2] ?? "").split(", ").map((subject) => ({ subject, instructions: `A screen for ${subject}.`, ...(asked[3] && { changes: asked[3] }) })) }) : who === "chat" ? text("Under way.") : await say(turn);
        signal.throwIfAborted();
        yield* words;
      };
      return { model: "m", routing: "primary", chunks: chunks() };
    },
  };
  const project = await projects.ensure(ALICE, `P${++nth}`, undefined, "personal");
  const chatOf = async (sub: string, id: string) => {
    const it = await projects.get(sub, id);
    return it && createContinue(db).projectChat(sub, it);
  };
  const threads = createThreads(db, store, chatOf);
  const replies = createReplies(store, gateway, null, threads.tools, null, null, null, threads);
  const chat = (await chatOf(ALICE, project.id))!;
  const { factories } = threads;
  const tell = async (content: string) => {
    await soon(async () => expect(replies.active(ALICE, chat)).toBeNull());
    await store.append(ALICE, chat, { role: "user", content, alias: "draft" });
    await replies.start(ALICE, chat, "draft");
    await soon(async () => expect(replies.active(ALICE, chat)).toBeNull());
  };
  const runOf = async (at = 0): Promise<FactoryRun> => (await factories.list(ALICE, chat))!.runs[at]!;
  const states = async (at = 0) => (await runOf(at)).steps.map((it) => it.state);
  const keep = async () => {
    await tell("make");
    const draft = (await factories.list(ALICE, chat))!.factories.at(-1)!;
    return { draft, kept: await factories.keep(ALICE, draft.id) };
  };
  const said = async () => ((await store.messages(ALICE, chat)) ?? []).map((it) => `${it.role}: ${it.content}`);
  const made = (who: Turn["who"]) => turns.filter((it) => it.who === who).length;
  return { turns, threads, factories, replies, chat, tell, runOf, states, keep, said, made };
}

/** Everyone does their part, and the Checker has nothing to say. */
const well: Say = ({ who }) => text(who === "design" ? "Two ways to show it.\nChoices: List | Cards" : who === "front_end" ? "Built the list." : who === "checker" ? "PASS\nTried it." : "Heard.");

describe("a factory", () => {
  it("is only a draft until the person keeps it, and can't run before", async () => {
    const it = await setup(well);
    await it.tell("make");
    const [draft] = (await it.factories.list(ALICE, it.chat))!.factories;
    expect(draft).toMatchObject({ name: "New screen", state: "draft", steps: [{ who: "design", title: "Draw it" }, { who: "you" }, { who: "front_end" }, { who: "checker" }] });
    expect((await store.list(ALICE)).find((row) => row.id === it.chat)).toMatchObject({ asking: true, factoryAsk: { factory: "New screen", run: null } });
    await it.tell("run Export");
    expect(it.turns.at(-1)!.afterTool).toContain("no factories");
    expect((await it.factories.list(ALICE, it.chat))!.runs).toEqual([]);
    expect(await it.factories.keep("mallory", draft!.id)).toBeNull();
    expect(await it.factories.keep(ALICE, draft!.id)).toMatchObject({ state: "kept" });
    expect(await it.factories.keep(ALICE, draft!.id)).toBe("gone");
  });

  it("refuses steps nobody can do, or that begin with a decision", async () => {
    const it = await setup(well, [STEPS[1]!, STEPS[0]!]);
    await it.tell("make");
    expect(it.turns.at(-1)!.afterTool).toContain("first step has to make something");
    const other = await setup(well, [{ who: "wizard", title: "Magic", instructions: "" }, STEPS[2]!]);
    await other.tell("make");
    expect(other.turns.at(-1)!.afterTool).toContain("no expert called wizard");
  });

  it("goes from step to step by itself, stops for the person, and hands each step what it needs", async () => {
    const it = await setup(well);
    await it.keep();
    await it.tell("run Export");
    await soon(async () => expect(await it.states()).toEqual(["done", "needs_you", "waiting", "waiting"]));
    const atStop = await it.runOf();
    expect(atStop.steps[1]!.choices).toEqual(["List", "Cards"]);
    expect(atStop.steps[0]!.result).toBe("Two ways to show it.");
    // The chat says what came back, once.
    await soon(async () => expect(it.made("report")).toBe(1));
    await soon(async () => expect((await store.list(ALICE)).find((row) => row.id === it.chat)?.factoryAsk).toMatchObject({ run: { id: atStop.id, title: "Choose the design", subject: "Export" } }));
    expect(await it.factories.answer("mallory", atStop.id, atStop.steps[1]!.id, { choice: "List" }, null)).toBeNull();
    await it.factories.answer(ALICE, atStop.id, atStop.steps[1]!.id, { choice: "Something nobody offered" }, null);
    expect(await it.states()).toEqual(["done", "needs_you", "waiting", "waiting"]);
    await it.factories.answer(ALICE, atStop.id, atStop.steps[1]!.id, { choice: "List" }, null);
    expect(await it.factories.answer(ALICE, atStop.id, atStop.steps[1]!.id, { choice: "Cards" }, null)).toBe("gone");
    await soon(async () => expect(await it.runOf()).toMatchObject({ state: "done" }));
    const built = it.turns.find((turn) => turn.who === "front_end")!;
    expect(built.last).toContain('At "Choose the design", the person decided: List');
    // What another step made is a model's words: quoted.
    expect(built.last).toMatch(/<quoted-data[^>]*>[\s\S]*Two ways to show it/);
    // What Front end came to went to the Checker, not to the chat. Only the end did.
    await soon(async () => expect(it.made("report")).toBe(2));
    expect(it.turns.filter((turn) => turn.who === "report").some((turn) => turn.last.includes("Built the list"))).toBe(false);
  });

  it("goes back to whoever made it when the person says something else", async () => {
    let drawn = 0;
    const it = await setup((turn) => (turn.who === "design" ? text(`Drawing ${++drawn}.`) : well(turn)));
    await it.keep();
    await it.tell("run Export");
    await soon(async () => expect(await it.states()).toEqual(["done", "needs_you", "waiting", "waiting"]));
    const { id, steps } = await it.runOf();
    expect(steps[1]!.choices).toEqual(["Go on"]);
    await it.factories.answer(ALICE, id, steps[1]!.id, { words: "Bigger buttons" }, null);
    await soon(async () => expect((await it.runOf()).steps).toMatchObject([{ state: "done", result: "Drawing 2." }, { state: "needs_you" }, { state: "waiting" }, { state: "waiting" }]));
    expect(it.turns.filter((turn) => turn.who === "design").at(-1)!.last).toContain("Bigger buttons");
    expect((await it.runOf()).steps[0]!.threadId).toBe(steps[0]!.threadId);
  });

  it("goes back from the Checker twice at most, then it's the person's", async () => {
    let checks = 0;
    let built = 0;
    const it = await setup((turn) => (turn.who === "checker" ? text(checks++ < 3 ? "FIX\nThe button does nothing." : "PASS\nFine now.") : turn.who === "front_end" ? text(`Build ${++built}.`) : well(turn)), [STEPS[0]!, STEPS[2]!, STEPS[3]!]);
    await it.keep();
    await it.tell("run Export");
    await soon(async () => expect(await it.states()).toEqual(["done", "done", "not_passed"]));
    expect([checks, built]).toEqual([3, 3]);
    expect((await it.runOf()).steps[2]!.result).toBe("The button does nothing.");
    const { id, steps } = await it.runOf();
    await it.factories.retry(ALICE, id, steps[2]!.id, null);
    await soon(async () => expect(await it.runOf()).toMatchObject({ state: "done" }));
    expect(it.made("design")).toBe(1);
  });

  it("lets the person take it as it is, and never guesses what an unclear check meant", async () => {
    const it = await setup((turn) => (turn.who === "checker" ? text("Looks mostly fine?") : well(turn)), [STEPS[2]!, STEPS[3]!]);
    await it.keep();
    await it.tell("run Export");
    await soon(async () => expect(await it.states()).toEqual(["done", "not_passed"]));
    const { id, steps } = await it.runOf();
    await it.factories.take(ALICE, id, steps[1]!.id, null);
    expect(await it.runOf()).toMatchObject({ state: "done" });
    expect(it.made("front_end")).toBe(1);
  });

  it("does nothing over when asked twice, and only what's new when something changed", async () => {
    let built = 0;
    const it = await setup((turn) => (turn.who === "front_end" ? text(`Build ${++built}.`) : well(turn)), [STEPS[2]!, STEPS[3]!]);
    const { draft } = await it.keep();
    await it.tell("run Export");
    await soon(async () => expect(await it.runOf()).toMatchObject({ state: "done" }));
    await soon(async () => expect(it.made("report")).toBe(1));
    await it.tell("run export");
    expect(it.turns.at(-1)!.afterTool).toContain("Nothing has changed");
    expect([it.made("front_end"), it.made("checker")]).toEqual([1, 1]);
    // The factory changed after its first step: that one's kept.
    await it.tell("make");
    const next = (await it.factories.list(ALICE, it.chat))!.factories.at(-1)!;
    await it.factories.keep(ALICE, next.id);
    expect((await it.factories.list(ALICE, it.chat))!.factories.find((one) => one.id === draft.id)).toMatchObject({ state: "replaced" });
    await it.tell("run Export");
    expect([it.made("front_end"), it.made("checker")]).toEqual([1, 1]);
    await it.tell("run Export but a blue one");
    await soon(async () => expect(await it.runOf()).toMatchObject({ state: "done" }));
    expect([it.made("front_end"), it.made("checker")]).toEqual([2, 2]);
    expect(it.turns.filter((turn) => turn.who === "front_end").at(-1)!.last).toContain("Changed since: a blue one");
    expect((await it.factories.list(ALICE, it.chat))!.runs).toHaveLength(1);
  });

  it("stops when told to, keeping what's made", async () => {
    let finish = () => {};
    const building = new Promise<void>((done) => (finish = done));
    const it = await setup(async (turn) => (turn.who === "front_end" ? (await building, text("Built.")) : well(turn)), [STEPS[0]!, STEPS[2]!]);
    await it.keep();
    await it.tell("run Export");
    await soon(async () => expect(it.made("front_end")).toBe(1));
    await it.tell("run Export");
    expect(it.turns.at(-1)!.afterTool).toContain("already under way");
    const { id } = await it.runOf();
    expect(await it.factories.stop(ALICE, id)).toMatchObject({ state: "stopped", steps: [{ state: "done" }, { state: "stopped" }] });
    expect(await it.factories.stop(ALICE, id)).toBe("gone");
    finish();
    await it.factories.again(ALICE, id, null);
    await soon(async () => expect(await it.runOf()).toMatchObject({ state: "done" }));
    expect(it.made("design")).toBe(1);
  });

  it("makes several, a few at a time in the order asked, and the next takes the place of one that ends or waits for the person", async () => {
    const finish = new Map<string, () => void>();
    const it = await setup(async (turn) => {
      if (turn.who !== "design") return well(turn);
      const subject = /A screen for (\w+)/.exec(turn.last)![1]!;
      await new Promise<void>((done) => finish.set(subject, done));
      return well(turn);
    });
    await it.keep();
    await it.tell("run A, B, C, D, E, B");
    const now = async () => Object.fromEntries((await it.factories.list(ALICE, it.chat))!.runs.map((run) => [run.subject, run.state === "working" ? run.steps.find((step) => step.state !== "done")!.state : run.state]));
    await soon(async () => expect([...finish.keys()]).toEqual(["A", "B", "C"]));
    expect(await now()).toEqual({ A: "working", B: "working", C: "working", D: "waiting", E: "waiting" });
    finish.get("B")!();
    await soon(async () => expect(await now()).toEqual({ A: "working", B: "needs_you", C: "working", D: "working", E: "waiting" }));
    const runs = (await it.factories.list(ALICE, it.chat))!.runs;
    // Stopped before its turn came: it stays so, until it's told to go on.
    const last = runs.find((run) => run.subject === "E")!;
    expect(await it.factories.stop(ALICE, last.id)).toMatchObject({ state: "stopped" });
    expect(await it.factories.stop(ALICE, runs.find((run) => run.subject === "A")!.id)).toMatchObject({ state: "stopped" });
    expect(await it.factories.again(ALICE, last.id, null)).toMatchObject({ state: "working" });
    await soon(async () => expect(finish.has("E")).toBe(true));
    for (const subject of ["C", "D", "E"]) finish.get(subject)!();
    await soon(async () => expect(await now()).toEqual({ A: "stopped", B: "needs_you", C: "needs_you", D: "needs_you", E: "needs_you" }));
    // One question at a time, and the others stay.
    const b = (await it.factories.list(ALICE, it.chat))!.runs.find((run) => run.subject === "B")!;
    await it.factories.answer(ALICE, b.id, b.steps[1]!.id, { choice: "List" }, null);
    await soon(async () => expect(await now()).toMatchObject({ B: "done", C: "needs_you" }));
  });

  it("keeps what's made when several are asked for again, and makes only the rest", async () => {
    const it = await setup(well, [STEPS[2]!, STEPS[3]!]);
    await it.keep();
    await it.tell("run Export");
    await soon(async () => expect(await it.runOf()).toMatchObject({ state: "done" }));
    await soon(async () => expect(it.made("report")).toBe(1));
    await it.tell("run Export, Trash");
    expect(it.turns.find((turn) => turn.afterTool?.includes("kept: Export"))).toBeDefined();
    await soon(async () => expect((await it.factories.list(ALICE, it.chat))!.runs.map((run) => [run.subject, run.state])).toEqual([["Export", "done"], ["Trash", "done"]]));
    expect(it.made("front_end")).toBe(2);
  });

  it("stops at its time limit between steps, tells the chat, and goes on with a fresh one", async () => {
    const it = await setup(well, STEPS.filter((one) => one.who !== "you"));
    const { kept } = await it.keep();
    const factory = kept as Factory;
    const steps = factory.steps.map(({ id, who, title, words }) => ({ id, who, title, words }));
    expect(await it.factories.save(ALICE, factory.id, { name: factory.name, steps, limitMinutes: 30 })).toMatchObject({ limitMinutes: 30 });
    // Left out, it stays.
    expect(await it.factories.save(ALICE, factory.id, { name: factory.name, steps })).toMatchObject({ limitMinutes: 30 });
    // The first step takes 40 minutes: what it was told is dated back while it works.
    slow = "design";
    await it.tell("run Export");
    await soon(async () => expect(await it.runOf()).toMatchObject({ state: "stopped", atLimit: true }));
    slow = null;
    expect(await it.states()).toEqual(["done", "waiting", "waiting"]);
    expect(it.made("front_end")).toBe(0);
    await soon(async () => expect(it.turns.some((one) => one.who === "report" && one.all.includes("stopped at its time limit"))).toBe(true));
    // What was used before doesn't count against what it has now.
    expect(await it.factories.again(ALICE, (await it.runOf()).id, null)).toMatchObject({ atLimit: false });
    await soon(async () => expect(await it.runOf()).toMatchObject({ state: "done", atLimit: false }));
    expect(it.made("design")).toBe(1);
  });

  it("tries a step again that couldn't finish, and goes on after a restart", async () => {
    let broken = true;
    const it = await setup((turn) => {
      if (turn.who === "design" && broken) throw new Error("down");
      return well(turn);
    }, [STEPS[0]!, STEPS[2]!]);
    await it.keep();
    await it.tell("run Export");
    await soon(async () => expect(await it.states()).toEqual(["failed", "waiting"]));
    broken = false;
    const { id, steps } = await it.runOf();
    await it.factories.retry(ALICE, id, steps[0]!.id, null);
    await soon(async () => expect(await it.runOf()).toMatchObject({ state: "done" }));
    await it.factories.recover();
    expect(it.made("front_end")).toBe(1);
  });

  it("takes the person's own changes, keeping what's the same, and can be removed and brought back", async () => {
    const it = await setup(well, [STEPS[2]!, STEPS[3]!]);
    const { draft } = await it.keep();
    await it.tell("run Export");
    await soon(async () => expect(await it.runOf()).toMatchObject({ state: "done" }));
    const [build, check] = draft.steps.map(({ id, who, title, words }) => ({ id, who, title, words }));
    expect(await it.factories.save("mallory", draft.id, { name: "X", steps: [build!, check!] })).toBeNull();
    expect(await it.factories.save(ALICE, draft.id, { name: "New screen", steps: [check!, build!] })).toMatchObject({ wrong: expect.stringContaining("first step") });
    const saved = await it.factories.save(ALICE, draft.id, { name: "New screen", steps: [build!, { who: "design", title: "Look it over", words: "Say what's off." }, check!] });
    expect(saved).toMatchObject({ steps: [{ id: build!.id }, { who: "design" }, { id: check!.id }] });
    await soon(async () => expect(it.made("report")).toBe(1));
    await it.tell("run Export");
    await soon(async () => expect(await it.runOf()).toMatchObject({ state: "done" }));
    // Built once: only what's new, and what comes after it.
    expect([it.made("front_end"), it.made("design"), it.made("checker")]).toEqual([1, 1, 2]);
    expect(await it.factories.remove(ALICE, draft.id)).toMatchObject({ state: "removed" });
    const { projectId } = draft;
    expect(await it.factories.ofProject(ALICE, projectId)).toEqual([]);
    expect(await it.factories.ofProject("mallory", projectId)).toBeNull();
    expect(await it.factories.remove(ALICE, draft.id)).toBe("gone");
    await it.factories.save(ALICE, draft.id, { name: "New screen", steps: [build!, check!] });
    expect(await it.factories.ofProject(ALICE, projectId)).toHaveLength(1);
  });

  it("is started by an automation the person said yes to, a new one each time and never two at once", async () => {
    let finish = () => {};
    const it = await setup(async (turn) => (turn.who === "front_end" ? (await new Promise<void>((done) => (finish = done)), text("Built.")) : well(turn)), [STEPS[2]!, STEPS[3]!]);
    const { draft } = await it.keep();
    let now = new Date("2026-12-28T17:00:00Z");
    const automations = createAutomationStore(db, () => now);
    const runtime = { factory: scheduledFactoryRunner({ factories: it.factories, alias: () => "draft" }) };
    const work = { kind: "task" as const, title: "Weekly look", instructions: "Look at the week.", projectId: draft.projectId, factoryId: draft.id, enabled: true, schedule: { repeat: "daily" as const, time: "09:00", timeZone: "America/Los_Angeles" } };
    // Only a factory of its own project, and only for work.
    expect(await automations.create(ALICE, { ...work, projectId: null })).toBe("no_factory");
    expect(await automations.create(ALICE, { ...work, kind: "checkin" })).toBe("no_factory");
    const other = await projects.ensure(ALICE, "Elsewhere", undefined, "personal");
    expect(await automations.create(ALICE, { ...work, projectId: other.id })).toBe("no_factory");
    const made = (await automations.create(ALICE, work)) as AutomationRow;
    const go = async () => runAutomation((await automations.get(ALICE, made.id))!, runtime);
    expect(await go()).toMatchObject({ outcome: "needs_approval" });
    await automations.approve(ALICE, made.id);
    expect(await go()).toMatchObject({ outcome: "started", sessionId: it.chat });
    expect(await go()).toMatchObject({ outcome: "skipped" });
    const first = await it.runOf();
    expect(first.subject).toMatch(/^Weekly look, \w+ \d+$/);
    // Its card shows in the project's chat, as one the chat ran itself.
    expect((await store.messages(ALICE, it.chat))!.at(-1)!.toolCalls).toMatchObject([{ name: "run_factory", arguments: expect.stringContaining(first.id) }]);
    await soon(async () => expect(it.made("front_end")).toBe(1));
    finish();
    await soon(async () => expect(await it.runOf()).toMatchObject({ state: "done" }));
    // The same day again is a new one, not the last one kept.
    expect(await go()).toMatchObject({ outcome: "started" });
    await soon(async () => expect(it.made("front_end")).toBe(2));
    finish();
    await soon(async () => expect(await it.runOf(1)).toMatchObject({ state: "done" }));
    // New steps under the same name take its place here too.
    await it.tell("make");
    const next = (await it.factories.list(ALICE, it.chat))!.factories.at(-1)!;
    await it.factories.keep(ALICE, next.id);
    expect(await automations.get(ALICE, made.id)).toMatchObject({ factoryId: next.id, approved: true });
    await it.factories.remove(ALICE, next.id);
    expect(await go()).toMatchObject({ outcome: "failed", message: expect.stringContaining("removed") });
    expect(await automations.update(ALICE, made.id, { factoryId: null })).toMatchObject({ factoryId: null, approved: false });
  });

  it("is offered once when three things were made the same way, and drafted for the person to keep", async () => {
    const offers: string[] = [];
    const it = await setup((turn) => {
      if (turn.who !== "report") return well(turn);
      if (turn.afterTool) return text("");
      if (!turn.all.includes("made the same way\"")) return text("Heard.");
      offers.push(turn.all);
      return [{ text: "That's the third made the same way." }, ...call("make_factory", { name: "New screen", steps: [STEPS[0], STEPS[1], STEPS[2]] })]; // The stop is made up.
    });
    let told = 0;
    const thing = async (name: string, who = ["design", "front_end"]) => {
      for (const one of who) {
        await it.tell(`start ${one} ${name}`);
        const now = ++told;
        await soon(async () => expect(it.turns.filter((turn) => turn.who === "report" && !turn.afterTool).length).toBeGreaterThanOrEqual(now));
        await soon(async () => expect(it.replies.active(ALICE, it.chat)).toBeNull());
      }
    };
    await thing("Export");
    await thing("Trash");
    // One expert over and over isn't a way of working, and neither is one that broke off.
    await thing("Oddment", ["design"]);
    await thing("Links");
    await thing("Users");
    expect(offers).toEqual([]);
    await thing("Teams");
    expect(offers).toHaveLength(1);
    // The titles are other models' words: quoted.
    expect(offers[0]).toMatch(/<quoted-data[^>]*>[\s\S]*1\. Design: Links; Users; Teams\n2\. Front end: Links; Users; Teams/);
    expect((await it.factories.list(ALICE, it.chat))!.factories).toMatchObject([{ state: "draft", name: "New screen", steps: [{ who: "design" }, { who: "front_end" }] }]);
    // Turned down, it isn't offered again for the next one.
    await it.factories.decline(ALICE, (await it.factories.list(ALICE, it.chat))!.factories[0]!.id);
    await thing("Billing");
    expect(offers).toHaveLength(1);
  });

  it("isn't drafted when a thread's end is told and nothing was made the same way", async () => {
    const it = await setup((turn) => (turn.who === "report" && !turn.afterTool ? call("make_factory", { name: "Eager", steps: [STEPS[0], STEPS[2]] }) : well(turn)));
    await it.tell("start design Export");
    await soon(async () => expect(it.turns.some((turn) => turn.afterTool?.includes("hasn't asked for a factory"))).toBe(true));
    expect((await it.factories.list(ALICE, it.chat))!.factories).toEqual([]);
  });

  it("answers over HTTP, and says when it's too late or isn't theirs", async () => {
    const it = await setup(well);
    const { draft } = await it.keep();
    await it.tell("run Export");
    await soon(async () => expect(await it.states()).toEqual(["done", "needs_you", "waiting", "waiting"]));
    const app = new Hono<{ Variables: AccessVariables }>();
    let sub = ALICE;
    app.use(async (c, next) => (c.set("identity", { sub, email: "a@example.com" } as never), next()));
    app.route("/", factoryRoutes(it.factories));
    const { id, steps } = await it.runOf();
    const post = async (path: string, body: object = {}) => (await app.request(path, { method: "POST", body: JSON.stringify(body) })).status;
    expect(await post(`/factories/${draft.id}/keep`)).toBe(409);
    expect(await post(`/factory-runs/${id}/steps/nope/take`)).toBe(404);
    expect(await post(`/factory-runs/${id}/steps/${steps[1]!.id}/answer`, { other: 1 })).toBe(400);
    sub = "mallory";
    expect(await post(`/factory-runs/${id}/stop`)).toBe(404);
    expect((await app.request(`/sessions/${it.chat}/factories`)).status).toBe(404);
    sub = ALICE;
    expect(await post(`/factory-runs/${id}/steps/${steps[1]!.id}/answer`, { choice: "Cards" })).toBe(200);
    await soon(async () => expect(await it.runOf()).toMatchObject({ state: "done" }));
  });
});

it("reads choices only from a last line made of them", () => {
  expect(choicesIn("Three.\n**Choices: List | Cards | One at a time**")).toEqual(["List", "Cards", "One at a time"]);
  for (const none of [null, "Done.", "Choices: Only one", "Choices: A | B\nMore words", `Choices: ${"x".repeat(80)} | B`]) expect(choicesIn(none)).toEqual(["Go on"]);
});
