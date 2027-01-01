import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type Checkpoint, type EngineAdapter, type EngineEvent, type Identity, isJustAnswered, type Message, type Session, type TaskSpec, type TaskView } from "@warpcore/contracts";
import type { Budget } from "@warpcore/contracts/budgets";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import { agentsForWork, STOPPED } from "../budgets/for-work";
import { type BudgetService, type Choice, createBudgets } from "../budgets/service";
import type { Db } from "../db/client";
import type { SandboxClient } from "../engines/sandbox-client";
import { parseTaskFile } from "../engines/task-file";
import type { Gateway } from "../gateway";
import { createSessionStore } from "../sessions/store";
import { createApplier } from "./apply";
import { NOTHING_LEFT } from "./edit-line";
import type { RepoReader } from "./repo-reader";
import { createTaskRunner } from "./runner";
import { createTaskStore } from "./store";

const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const REPO = { remote: "https://github.com/octocat/hello", baseRef: "main" };
const diff = (word: string) => `diff --git a/hello.txt b/hello.txt\nnew file mode 100644\n--- /dev/null\n+++ b/hello.txt\n@@ -0,0 +1 @@\n+${word}\n`;

type Script = (id: string, engine: Engine) => AsyncGenerator<EngineEvent>;
class Engine implements EngineAdapter {
  id = "claude-code" as const;
  scripts: Script[] = [];
  given: string[] = [];
  work: (string | null)[] = [];
  parked = new Map<string, Checkpoint>();
  private play(id: string, text: string, work: string | null) {
    this.given.push(text);
    this.work.push(work);
    return this.scripts.shift()!(id, this);
  }
  start = (task: TaskSpec) => this.play(task.id, task.instructions, null);
  resume = (it: Checkpoint) => this.play(it.taskId, parseTaskFile(it.taskFile).text, parseTaskFile(it.taskFile).work?.diff ?? null);
  pause = async (id: string) => this.parked.get(id)!;
  cancel = async () => undefined;
}
const changes = (summary: string, word = "hi"): Script =>
  async function* () {
    yield { type: "step_started", step: 0, title: "Write" };
    yield { type: "proposal", step: 0, proposalId: "p:0", summary, diff: diff(word) };
    yield { type: "step_done", step: 0, summary };
  };
const answers = (summary: string): Script =>
  async function* () {
    yield { type: "step_started", step: 0, title: "Look" };
    yield { type: "step_done", step: 0, summary };
  };
const asks = (question: string): Script =>
  async function* (id, engine) {
    yield { type: "step_started", step: 0, title: "Look" };
    engine.parked.set(id, { taskId: id, step: 0, taskFile: engine.given.at(-1)!, stepLog: [], summary: "Waiting", createdAt: new Date(0).toISOString() });
    yield { type: "needs_input", step: 0, question };
  };

const named: Gateway = {
  aliases: () => [{ alias: "coding", description: "", model: "claude-code/sonnet", fallback: "" }],
  spend: async () => null as never,
  stream: async (_alias, messages) => ({ model: "m", routing: "primary", chunks: (async function* () { yield { text: messages[0]!.content.startsWith("Name this") ? "Greeting file" : messages[0]!.content.includes("you review them") ? (await reviewer(messages)) : "A model's reply" }; })() }),
};
let reviewer: (messages: { content: string }[]) => string | Promise<string>;

let engine: Engine;
let blocked: string | null;
const read: string[] = [];
const reader: RepoReader = {
  list: async (remote, branch) => (read.push(`list ${remote} ${branch}`), { files: ["README.md", "src/a.ts"], more: false }),
  text: async (remote, branch, path, at) => (read.push(`${path} at ${at ?? branch}`), path === "README.md" ? "Hello\n" : null),
};
/** `owner`: who runs this Warpcore, and so may read its repos. */
function setup(budgets: BudgetService | null = null, { owner = "alice", copy = {} }: { owner?: string; copy?: Pick<SandboxClient, "openCopy" | "byHand"> } = {}) {
  const store = createTaskStore(db);
  const runner = createTaskRunner({
    store,
    parts: { adapter: engine, sandboxes: { ...copy, create: async () => ({ id: "s", workdir: "/w", gateway: { baseUrl: "", apiKey: "" }, exec: async function* () {}, stop: async () => undefined }) }, keys: { issue: async () => "k", revoke: async () => null }, blocked: () => blocked },
    applier: createApplier({ github: null, personalOwners: [] }),
  });
  const parts: unknown[] = [{ verify: async (sub: string) => ({ sub, email: `${sub}@example.com` }) }, createSessionStore(db), named, null, null, undefined, null, { store, runner, files: reader }, null, null, { service: {}, isOwner: (it: Identity) => it.sub === owner }];
  // Every part in between is left out.
  parts[31] = budgets;
  const app = createApp(...(parts as Parameters<typeof createApp>));
  const call = async <T>(method: string, path: string, body?: unknown) => {
    const response = await app.request(`/api${path}`, { method, headers: { [ACCESS_HEADER]: "alice", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: (await response.json().catch(() => null)) as T };
  };
  const chat = async (more: object = { repo: REPO }) => (await call<{ session: Session }>("POST", "/sessions", more)).body.session;
  const say = async (id: string, content: string, more: object = {}) => {
    await call("POST", `/sessions/${id}/messages`, { content });
    return call<{ reply: unknown; work?: string; error?: { message: string } }>("POST", `/sessions/${id}/replies`, { alias: "coding", ...more });
  };
  const messages = async (id: string) => (await call<{ messages: Message[] }>("GET", `/sessions/${id}/messages`)).body.messages.map((it) => `${it.role}: ${it.content}`);
  const tasks = async (id: string) => (await call<{ tasks: TaskView[] }>("GET", `/tasks?sessionId=${id}`)).body.tasks;
  return { runner, call, chat, say, messages, tasks };
}
const later = () => new Promise((done) => setTimeout(done, 60));

beforeAll(() => migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") }));
beforeEach(() => {
  engine = new Engine();
  blocked = null;
  reviewer = () => "PASS";
});

describe("work an expert is in charge of", () => {
  const code = (word: string): Script => async function* () {
    yield { type: "step_started", step: 0, title: "Write" };
    yield { type: "proposal", step: 0, proposalId: "p:0", summary: `Wrote ${word}.`, diff: `diff --git a/api/a.ts b/api/a.ts\n--- a/api/a.ts\n+++ b/api/a.ts\n@@ -1 +1 @@\n-old\n+${word}\n` };
    yield { type: "step_done", step: 0, summary: `Wrote ${word}.` };
  };
  const reviewsOf = (task: TaskView) => (task.waiting?.kind === "proposal" ? task.waiting.reviews?.map((it) => [it.by, it.passes]) : null);
  const withExpert = async (it: ReturnType<typeof setup>) => {
    const { id } = await it.chat();
    await it.call("PATCH", `/sessions/${id}`, { expert: "back_end" });
    return id;
  };

  it("goes back to it with what the review found, and reaches the person once it passes", async () => {
    const it_ = setup();
    const id = await withExpert(it_);
    engine.scripts.push(code("one"), code("two"));
    reviewer = (messages) => (messages[1]!.content.includes("+one") ? "FIX\napi/a.ts: one is wrong." : "PASS");
    await it_.say(id, "Write it.");
    await it_.runner.settled();
    await later();
    expect(engine.given).toHaveLength(2);
    expect(engine.given[1]).toContain("one is wrong");
    expect(engine.work[1]).toContain("+one");
    // The first try stays between the experts.
    expect(await it_.messages(id)).toEqual(["user: Write it.", "assistant: Wrote two."]);
    const [task] = await it_.tasks(id);
    expect([task!.state, reviewsOf(task!)]).toEqual(["needs_you", [["back_end", true], ["checker", true]]]);
    expect((await it_.call<{ diff: string; earlier: string | null }>("GET", `/tasks/${task!.id}/diff`)).body.earlier).toBeNull();
  });

  it("goes back twice at most, and then says what's still open", async () => {
    const it_ = setup();
    const id = await withExpert(it_);
    engine.scripts.push(code("one"), code("two"), code("three"), code("four"));
    reviewer = () => "FIX\napi/a.ts: still wrong.";
    await it_.say(id, "Write it.");
    await it_.runner.settled();
    expect(engine.given).toHaveLength(3);
    const [task] = await it_.tasks(id);
    expect(task!.waiting).toMatchObject({ kind: "proposal", reviews: [{ by: "back_end", passes: false, words: "api/a.ts: still wrong." }] });
    // The person's own words start the count again.
    engine.scripts.push(code("five"), code("six"));
    await it_.say(id, "Try once more.");
    await it_.runner.settled();
    expect(engine.given).toHaveLength(6);
  });

  describe("small things the Checker fixes itself", () => {
    const page = (words: string, path = "web/a.tsx"): Script => async function* () {
      yield { type: "step_started", step: 0, title: "Write" };
      yield { type: "proposal", step: 0, proposalId: "p:0", summary: "Wrote it.", diff: `diff --git a/${path} b/${path}\nindex 1..${words.length} 100644\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-old\n+  ${words}\n` };
      yield { type: "step_done", step: 0, summary: "Wrote it." };
    };
    const polishing = (path: string, was: string, now: string) => (messages: { content: string }[]) =>
      messages[0]!.content.includes("You're the Checker") ? `PASS\nCHANGE ${path}\n- ${was}\n+ ${now}` : "PASS";
    const FIXED = [{ path: "web/a.tsx", was: "<p>Teh notes</p>", now: "<p>The notes</p>" }];
    const go = async (...scripts: Script[]) => {
      const it_ = setup();
      const id = await withExpert(it_);
      let asked = 0;
      const answer = polishing("web/a.tsx", "<p>Teh notes</p>", "<p>The notes</p>");
      reviewer = (messages) => (asked++, answer(messages));
      engine.scripts.push(...scripts);
      await it_.say(id, "Write it.");
      await it_.runner.settled();
      await later();
      const [task] = await it_.tasks(id);
      const { diff } = (await it_.call<{ diff: string }>("GET", `/tasks/${task!.id}/diff`)).body;
      return { task: task!, diff, asked: () => asked, said: await it_.messages(id) };
    };

    it("tries them once more, and doesn't read the same changes twice", async () => {
      const { task, diff, asked, said } = await go(page("<p>Teh notes</p>"), page("<p>The notes</p>"));
      expect(engine.given).toHaveLength(2);
      expect(engine.given[1]).toContain("tests that cover them");
      expect(engine.work[1]).toContain("+  <p>The notes</p>");
      expect(asked()).toBe(2);
      expect(diff).toContain("+  <p>The notes</p>");
      expect(task).toMatchObject({ state: "needs_you", waiting: { reviews: [{ by: "front_end" }, { by: "checker", passes: true, words: "", fixed: FIXED }] } });
      expect(said).toEqual(["user: Write it.", "assistant: Wrote it."]);
    });

    it("has anything else that changed read again, and fixes nothing more", async () => {
      const { task, asked } = await go(page("<p>Teh notes</p>"), page("<p>Teh notes</p>"));
      expect(asked()).toBe(4);
      expect(engine.given).toHaveLength(2);
      expect(task.waiting).toMatchObject({ reviews: [{ passes: true }, { by: "checker", passes: true }] });
      expect(JSON.stringify(task.waiting)).not.toContain("fixed");
    });

    it("keeps the finished work when the tests couldn't run", async () => {
      const { task, diff } = await go(page("<p>Teh notes</p>"), async function* () {
        yield { type: "failed", step: 0, message: "Out of budget.", retryable: false };
      });
      expect(task).toMatchObject({ state: "needs_you", waiting: { kind: "proposal", summary: "Wrote it.", reviews: [{}, { fixed: FIXED }] } });
      expect(diff).toContain("+  <p>The notes</p>");
    });

    it("has no tests to run for a document", async () => {
      const it_ = setup();
      const id = await withExpert(it_);
      reviewer = polishing("docs/a.md", "Teh notes", "The notes");
      engine.scripts.push(page("Teh notes", "docs/a.md"));
      await it_.say(id, "Write it.");
      await it_.runner.settled();
      expect(engine.given).toHaveLength(1);
      const [task] = await it_.tasks(id);
      expect((await it_.call<{ diff: string }>("GET", `/tasks/${task!.id}/diff`)).body.diff).toContain("+  The notes");
    });
  });

  it("stops while it's being reviewed", async () => {
    const it_ = setup();
    const id = await withExpert(it_);
    engine.scripts.push(code("one"));
    let reading!: () => void;
    const began = new Promise<void>((done) => (reading = done));
    reviewer = () => (reading(), new Promise((done) => setTimeout(() => done("PASS"), 400)));
    const { body } = await it_.say(id, "Write it.");
    await began;
    expect((await it_.tasks(id))[0]!.state).toBe("thinking");
    await it_.call("POST", `/tasks/${body.work}/stop`);
    await it_.runner.settled();
    expect((await it_.tasks(id))[0]!.state).toBe("stopped");
  });

  it("keeps finished changes when a restart cuts the review off", async () => {
    const it_ = setup();
    const id = await withExpert(it_);
    engine.scripts.push(code("one"));
    let reading!: () => void;
    const began = new Promise<void>((done) => (reading = done));
    let go!: (text: string) => void;
    reviewer = () => (reading(), new Promise((done) => (go = done)));
    await it_.say(id, "Write it.");
    await began;
    await setup().runner.recover();
    expect((await it_.tasks(id))[0]).toMatchObject({ state: "needs_you", waiting: { kind: "proposal", summary: "Wrote one." } });
    reviewer = () => "PASS";
    go("PASS");
    await it_.runner.settled();
  });

  it("leaves work nobody in particular has as it was", async () => {
    const it_ = setup();
    const { id } = await it_.chat();
    engine.scripts.push(code("one"));
    reviewer = () => "FIX\nNo.";
    await it_.say(id, "Write it.");
    await it_.runner.settled();
    expect(engine.given).toHaveLength(1);
    expect(reviewsOf((await it_.tasks(id))[0]!)).toBeUndefined();
  });
});

describe("work asked for in a chat", () => {
  it("starts right away in the chat's repo, says what it did there, and names both from what was asked", async () => {
    const { runner, call, chat, say, messages, tasks } = setup();
    const made = await chat();
    expect(made.repo).toEqual(REPO);
    engine.scripts.push(changes("Added a greeting."));
    const { status, body } = await say(made.id, "Please could you add a file that says hello to everybody.");
    expect([status, body.reply]).toEqual([202, null]);
    await runner.settled();
    await later();
    expect(await messages(made.id)).toEqual(["user: Please could you add a file that says hello to everybody.", "assistant: Added a greeting."]);
    expect(await tasks(made.id)).toMatchObject([{ id: body.work, title: "Greeting file", asked: true, state: "needs_you", repo: REPO, autonomy: "auto", waiting: { kind: "proposal" } }]);
    expect((await call<{ session: Session }>("GET", `/sessions/${made.id}`)).body.session.title).toBe("Greeting file");
    const [listed] = (await call<{ sessions: Session[] }>("GET", "/sessions")).body.sessions;
    expect([listed?.replyState, listed?.needsYou]).toEqual([null, true]);
  });

  it("carries on the same work with what's said next, and keeps the changes before it apart", async () => {
    const { runner, call, chat, say, messages, tasks } = setup();
    const { id } = await chat();
    engine.scripts.push(changes("Added a greeting.", "hi"), changes("It's warmer now.", "hello!"));
    const first = await say(id, "Add a greeting.");
    await runner.settled();
    const second = await say(id, "Make it warmer.");
    await runner.settled();
    expect(second.body.work).toBe(first.body.work);
    expect(engine.work).toEqual([null, diff("hi").trimEnd() + "\n"]);
    expect(engine.given[1]).toContain("After seeing your changes, the person said:\nMake it warmer.");
    expect((await messages(id)).at(-1)).toBe("assistant: It's warmer now.");
    expect(await tasks(id)).toHaveLength(1);
    expect((await call("GET", `/tasks/${first.body.work}/diff`)).body).toEqual({ diff: diff("hello!"), earlier: diff("hi") });
  });

  it("answers a question in words, and leaves nothing waiting", async () => {
    const { runner, chat, say, messages, tasks } = setup();
    const { id } = await chat();
    engine.scripts.push(answers("It prints hello."), changes("Done."));
    await say(id, "What does this do?");
    await runner.settled();
    expect((await messages(id)).at(-1)).toBe("assistant: It prints hello.");
    const [task] = await tasks(id);
    expect(isJustAnswered(task!)).toBe(true);
    // New work after that, which is told what was said.
    await say(id, "Fix it.");
    await runner.settled();
    expect(await tasks(id)).toHaveLength(2);
    expect(engine.given[1]).toMatch(/^Fix it\.\n\n[\s\S]*Person: What does this do\?\n\nYou: It prints hello\./);
  });

  it("asks in the chat, and takes the next message as the answer", async () => {
    const { runner, chat, say, messages, tasks } = setup();
    const { id } = await chat();
    engine.scripts.push(asks("Phone too? [options: Yes, both* | Just desktop]"), changes("Both are fixed."));
    await say(id, "Fix the labels.");
    await runner.settled();
    expect((await messages(id)).at(-1)).toBe("assistant: Phone too?");
    expect((await tasks(id))[0]).toMatchObject({ state: "needs_you", waiting: { kind: "question" } });
    await say(id, "Yes, both");
    await runner.settled();
    expect(engine.given[1]).toContain("The person's answer: Yes, both");
    expect((await messages(id)).slice(-2)).toEqual(["user: Yes, both", "assistant: Both are fixed."]);
  });

  it("hears what was said while it worked, once it stops", async () => {
    const { runner, chat, say, messages, tasks } = setup();
    const { id } = await chat();
    let go = () => {};
    const held = new Promise<void>((resolve) => (go = resolve));
    engine.scripts.push(
      async function* (task, it) {
        await held;
        yield* changes("Added it.")(task, it);
      },
      changes("Blue too."),
    );
    const first = await say(id, "Add it.");
    const second = await say(id, "And make it blue.");
    expect(second.body.work).toBe(first.body.work);
    go();
    await runner.settled();
    await later();
    await runner.settled();
    expect(engine.given).toHaveLength(2);
    expect(engine.given[1]).toContain("And make it blue.");
    expect((await messages(id)).at(-1)).toBe("assistant: Blue too.");
    expect(await tasks(id)).toHaveLength(1);
  });

  it("starts new work once the changes were discarded, and again after a failure", async () => {
    const { runner, call, chat, say, tasks } = setup();
    const { id } = await chat();
    engine.scripts.push(changes("Added it."), async function* () { yield { type: "failed", step: null, message: "It broke.", retryable: false }; }, changes("Added it again."));
    const first = await say(id, "Add it.");
    await runner.settled();
    await call("POST", `/tasks/${first.body.work}/reject`);
    await say(id, "Try another way.");
    await runner.settled();
    // Try again: the same newest message, with nothing new said.
    await call("POST", `/sessions/${id}/replies`, { alias: "coding" });
    await runner.settled();
    expect((await tasks(id)).map((it) => it.state)).toEqual(["needs_you", "failed", "done"]);
    expect(engine.given[2]).toMatch(/^Try another way\./);
  });

  it("gets a model's reply with no repo, in a work chat, and when no agent can work here", async () => {
    const { call, chat, say } = setup();
    expect((await say((await chat({})).id, "Hello")).body.reply).toBeTruthy();
    const { id } = await chat();
    expect((await call<{ session: Session }>("PATCH", `/sessions/${id}`, { repo: null })).body.session.repo).toBeNull();
    expect((await say(id, "Hello")).body.reply).toBeTruthy();
    blocked = "Sign in to Claude Code.";
    expect((await say((await chat()).id, "Hello")).body.reply).toBeTruthy();
    expect(engine.given).toEqual([]);
  });

  it("says why it can't start, and leaves no work behind", async () => {
    const { runner, chat, say, tasks } = setup();
    const { id } = await chat();
    runner.hold(true);
    const { status, body } = await say(id, "Add it.");
    expect([status, body.error?.message]).toEqual([409, "Warpcore is updating. Start it once it's back."]);
    expect(await tasks(id)).toEqual([]);
  });
});

describe("work asked for in a chat, inside a budget", () => {
  const budget = (agentId: string): Budget => ({ id: randomUUID(), name: agentId, agentId, keepPercent: null, pastPlan: false, capUsd: null, capEvery: "week", keepCredits: null, uses: [], projectIds: [], asksFirst: false });
  const plan = budget("claude-code");
  const paid = budget("openrouter");
  const stopped: Choice = { paused: { budget: plan, why: "used-up", until: null, goOn: [paid] } };
  /** The plan is used up, so only the paid one that's picked goes on. */
  const usedUp = () => {
    const it = createBudgets({ db, usage: async () => ({}) as never, can: () => true, agents: () => [], order: () => [], aliases: [] });
    const choose = vi.fn<BudgetService["choose"]>(async (_who, work) => (work.picked === paid.id ? { budget: paid, agents: ["openrouter"], pastPlan: ["openrouter"] } : stopped));
    return { ...it, choose };
  };

  it("starts nothing once it stopped, says so as a reply does, and goes on with what the person picks", async () => {
    const budgets = usedUp();
    const { runner, chat, say, call, tasks } = setup(budgets);
    const made = await chat();
    const { status, body } = await say(made.id, "Add a greeting");
    expect([status, body.work]).toEqual([202, undefined]);
    expect(body.reply).toMatchObject({ id: expect.any(String) });
    expect(await tasks(made.id)).toEqual([]);
    expect((await call("GET", `/sessions/${made.id}/budget?alias=coding`)).body).toMatchObject({ budget: null, paused: { why: "used-up", goOn: [{ id: paid.id }] } });
    expect(budgets.choose.mock.calls.every(([, work]) => work.repo)).toBe(true);

    engine.scripts.push(changes("Added a greeting."));
    const again = await call<{ work: string }>("POST", `/sessions/${made.id}/replies`, { alias: "coding", budgetId: paid.id });
    expect(again.body.work).toEqual(expect.any(String));
    // The run asks again as it starts, with the same pick.
    const who = agentsForWork({ budgets, tasks: createTaskStore(db), sessions: createSessionStore(db), order: () => ["claude-code"] });
    expect(await who("coding", again.body.work)).toEqual({ agents: ["openrouter"] });
    expect([budgets.mayPay(again.body.work, "openrouter"), budgets.mayPay(again.body.work, "claude-code")]).toEqual([true, false]);
    await runner.settled();
    await later();
    // Saying more goes on with the same work, so it's stopped in the same way, and the changes stay.
    expect((await say(made.id, "And a goodbye")).body.reply).not.toBeNull();
    expect(await tasks(made.id)).toMatchObject([{ state: "needs_you" }]);
  });

  it("goes by the chat's own budget when nobody picked, and by the order in Settings when none covers it", async () => {
    const budgets = usedUp();
    const { chat, call } = setup(budgets);
    const sessions = createSessionStore(db);
    const store = createTaskStore(db);
    const made = await chat();
    const row = (await store.create("alice", made.id, { instructions: "x", alias: "coding", spendCapUsd: 2, policy: "auto", urgent: false, repo: REPO }))!;
    const who = agentsForWork({ budgets, tasks: store, sessions, order: () => ["claude-code"] });
    expect(await who("coding", row.id)).toEqual({ stopped: STOPPED });
    await call("PATCH", `/sessions/${made.id}`, { budgetId: paid.id });
    expect(await who("coding", row.id)).toEqual({ agents: ["openrouter"] });
    budgets.note(row.id, { use: "automations", picked: null });
    budgets.choose.mockResolvedValueOnce(null);
    expect(await who("coding", row.id)).toEqual(["claude-code"]);
    expect(budgets.choose.mock.lastCall?.[1]).toMatchObject({ use: "automations", repo: true });
  });
});

describe("the changes beside the chat", () => {
  it("lists and reads the files of the chat's repo, and nothing outside it", async () => {
    const { call, chat } = setup();
    const { id } = await chat();
    expect((await call("GET", `/sessions/${id}/files`)).body).toEqual({ repo: REPO, files: ["README.md", "src/a.ts"], more: false });
    expect((await call("GET", `/sessions/${id}/files/text?path=README.md`)).body).toEqual({ text: "Hello\n" });
    expect((await call("GET", `/sessions/${id}/files/text?path=src/a.ts`)).body).toEqual({ text: null });
    for (const path of ["", "/etc/passwd", "../secret", "src/../../secret"]) expect((await call("GET", `/sessions/${id}/files/text?path=${encodeURIComponent(path)}`)).status).toBe(400);
    const bare = await chat({});
    expect((await call("GET", `/sessions/${bare.id}/files`)).status).toBe(404);
  });

  it("reads a changed file as it was before the change, and says what only the latest fix changed", async () => {
    const { runner, call, chat, say } = setup();
    const { id } = await chat();
    engine.scripts.push(changes("Added a greeting.", "hi"), changes("It's warmer now.", "hello!"));
    const { body } = await say(id, "Add a greeting.");
    await runner.settled();
    expect((await call("GET", `/tasks/${body.work}/files/text?path=README.md`)).body).toEqual({ text: "Hello\n" });
    expect((await call("GET", `/tasks/${body.work}/files/text?path=../x`)).status).toBe(400);
    // One round so far: no fix to show apart.
    expect((await call("GET", `/tasks/${body.work}/latest-fix`)).body).toEqual({ diff: null });
    await say(id, "Make it warmer.");
    await runner.settled();
    const { diff: fix } = (await call<{ diff: string }>("GET", `/tasks/${body.work}/latest-fix`)).body;
    expect(fix).toContain("-hi");
    expect(fix).toContain("+hello!");
  });

  it("takes a line changed by hand, and the agent goes on from it", async () => {
    const { runner, call, chat, say } = setup();
    const { id } = await chat();
    engine.scripts.push(changes("Added a greeting.", "hi"), changes("Done.", "hi"));
    const { body } = await say(id, "Add a greeting.");
    await runner.settled();
    const { diff } = (await call<{ diff: string }>("GET", `/tasks/${body.work}/diff`)).body;
    const path = /^\+\+\+ b\/(.+)$/m.exec(diff)![1]!;
    const line = Number(/^@@ -\S+ \+(\d+)/m.exec(diff)![1]) + diff.split("\n").slice(diff.split("\n").findIndex((it) => it.startsWith("@@")) + 1).filter((it) => !it.startsWith("-")).indexOf("+hi");
    const edit = (over: object = {}) => call("POST", `/tasks/${body.work}/edit`, { path, line, code: "hi", text: "good day", ...over });
    expect((await edit({ path: "../x" })).status).toBe(400);
    expect((await edit({ code: "other" })).status).toBe(409);
    expect((await edit()).status).toBe(200);
    // Sent twice: the line says something else now.
    expect((await edit()).status).toBe(409);
    expect((await call<{ diff: string }>("GET", `/tasks/${body.work}/diff`)).body.diff).toContain("+good day");
    await say(id, "Now the tests.");
    await runner.settled();
    expect(engine.work[1]).toContain("+good day");
    expect(engine.given[1]).toContain(`The person changed lines in these files themselves, which are in your copy now. Keep what they changed, unless they ask for something else:\n- "${path}"`);
  });

  it("takes in what the person changed in its copy, before the agent goes on or it's sent", async () => {
    let there: string | null = null;
    const kept: string[] = [];
    const { runner, call, chat, say } = setup(null, {
      copy: {
        openCopy: async (id) => `/copies/${id}`,
        byHand: async () => {
          const now = there;
          return now === null ? null : { diff: now, keep: async () => void (kept.push(now), (there = null)) };
        },
      },
    });
    const { id } = await chat();
    engine.scripts.push(changes("Added a greeting.", "hi"), changes("Done.", "mine"));
    const { body } = await say(id, "Add a greeting.");
    const work = body.work!;
    await runner.settled();
    expect(await runner.openCopy("alice", work)).toBe(`/copies/${work}`);
    expect(await runner.openCopy("someone-else", work)).toBeNull();

    const saved = async () => (await call<{ diff: string }>("GET", `/tasks/${work}/diff`)).body.diff;
    const other = "diff --git a/other.txt b/other.txt\nnew file mode 100644\n--- /dev/null\n+++ b/other.txt\n@@ -0,0 +1 @@\n+x\n";
    there = diff("mine") + other;
    expect(await runner.bringIn(work)).toBe(true);
    expect(await saved()).toBe(diff("mine") + other);
    expect(kept).toHaveLength(1);
    const { task } = (await call<{ task: TaskView }>("GET", `/tasks/${work}`)).body;
    expect(task.waiting).toMatchObject({ kind: "proposal", files: [{ path: "hello.txt" }, { path: "other.txt" }] });

    // Every change taken back: there's nothing to send, and the last ones stay to look at.
    there = "";
    const sent = await call<{ error: { message: string } }>("POST", `/tasks/${work}/approve`, {});
    expect([sent.status, sent.body.error.message]).toEqual([409, NOTHING_LEFT]);
    expect(await saved()).toContain("+mine");

    // Saved just before the next message: the agent hears of it, each file once.
    there = diff("last") + other;
    await say(id, "Now the tests.");
    await runner.settled();
    expect(engine.work[1]).toBe(diff("last") + other);
    expect(engine.given[1]!.match(/^- "hello\.txt"$/gm)).toHaveLength(1);
  });

  it("reads no repo for anyone but the owner", async () => {
    const { runner, call, chat, say } = setup(null, { owner: "someone-else" });
    const { id } = await chat();
    engine.scripts.push(changes("Added a greeting."));
    const { body } = await say(id, "Add a greeting.");
    await runner.settled();
    read.length = 0;
    for (const path of [`/sessions/${id}/files`, `/sessions/${id}/files/text?path=README.md`, `/tasks/${body.work}/files/text?path=README.md`]) expect((await call("GET", path)).status).toBe(404);
    expect((await call("POST", `/tasks/${body.work}/edit`, { path: "README.md", line: 1, code: "hi", text: "x" })).status).toBe(404);
    expect(read).toEqual([]);
  });

  it("keeps the line a message is about, and tells the work which one", async () => {
    const { runner, call, chat, say } = setup();
    const { id } = await chat();
    engine.scripts.push(changes("Added a greeting."), changes("Warmer."));
    const { body } = await say(id, "Add a greeting.");
    await runner.settled();
    const about = { taskId: body.work!, path: "hello.txt", line: 1, side: "new", code: "hi" };
    await call("POST", `/sessions/${id}/messages`, { content: "Too short.", about });
    expect((await call<{ messages: Message[] }>("GET", `/sessions/${id}/messages`)).body.messages.at(-1)).toMatchObject({ content: "Too short.", about });
    await call("POST", `/sessions/${id}/replies`, { alias: "coding" });
    await runner.settled();
    expect(engine.given[1]).toContain("About hello.txt, line 1: `hi`\n\nToo short.");
  });
});

describe("combining two skills from a chat", () => {
  it("is told how, goes by what it does, and keeps its skills as the talk goes on", async () => {
    const { chat, say, tasks } = setup();
    engine.scripts = [changes("One skill."), changes("Shorter.")];
    const session = await chat();
    await say(session.id, "Make them one.\n\nSkills to combine: release-notes, changelog-writer");
    await vi.waitFor(async () => expect((await tasks(session.id))[0]!.state).toBe("needs_you"));
    expect(engine.given[0]).toContain("LEFT-OUT.md");
    expect((await tasks(session.id))[0]).toMatchObject({ title: "One skill from Release notes and Changelog writer", combines: ["release-notes", "changelog-writer"] });
    await say(session.id, "Shorter, please.");
    await vi.waitFor(() => expect(engine.given).toHaveLength(2));
    await vi.waitFor(async () => expect((await tasks(session.id))[0]!.state).toBe("needs_you"));
    expect((await tasks(session.id))[0]!.combines).toHaveLength(2);
  });
});
