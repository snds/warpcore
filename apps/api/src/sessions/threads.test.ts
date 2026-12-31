import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../db/client";
import { asks } from "../db/schema";
import { GatewayError, type ChatMessage, type Gateway, type GatewayChunk, type StreamOptions } from "../gateway";
import { createContinue } from "../projects/continue";
import { createProjectStore } from "../projects/store";
import type { ChatWork } from "../tasks/chat-work";
import { askFormTool } from "./ask-form-tool";
import { askPersonTool } from "./ask-person-tool";
import { createReplies } from "./replies";
import { createSessionStore } from "./store";
import { createThreads, MAX_UNASKED, type Over } from "./threads";

const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const store = createSessionStore(db);
const projects = createProjectStore(db);
const ALICE = "alice";
const REPO = { remote: "https://github.com/octocat/hello", baseRef: "main" };

type Turn = { messages: ChatMessage[]; options?: StreamOptions; last: string };
type Say = (turn: Turn) => GatewayChunk[] | Promise<GatewayChunk[]>;
const calls = (...list: [string, object][]): GatewayChunk[] => [{ toolCalls: list.map(([name, args], at) => ({ id: `c${at}`, name, arguments: JSON.stringify(args) })) }];
const start = (title: string, more: object = {}): [string, object] => ["start_thread", { title, instructions: `Do ${title}`, ...more }];

/** `chat` answers in the project's own chat, `thread` in a thread, `told` when the chat hears of its threads. */
async function setup(say: { chat: Say; thread?: Say; told?: Say }, { work = null, repos = [] as (typeof REPO)[], aliases = ["draft", "coding"] } = {} as { work?: ChatWork | null; repos?: (typeof REPO)[]; aliases?: string[] }) {
  const told: Turn[] = [];
  const offered: string[][] = [];
  const gateway: Gateway = {
    aliases: () => aliases.map((alias) => ({ alias, description: "", model: "ollama_chat/m", fallback: "m" })),
    spend: async () => null,
    stream: async (_alias, messages, signal, options) => {
      const system = messages.filter((it) => it.role === "system").map((it) => it.content).join("\n");
      const turn = { messages, options, last: messages.at(-1)!.content };
      const chunks = async function* (): AsyncGenerator<GatewayChunk> {
        if (/^(Name this|Summarise|Suggest up to)/.test(messages[0]!.content)) return yield { text: "A name" };
        const isTold = system.includes("threads have stopped");
        const inChat = system.includes("This chat runs one of");
        if (inChat) offered.push(options?.tools?.map((it) => it.name) ?? []);
        if (isTold) told.push(turn);
        const words = await (isTold ? (say.told ?? (() => [{ text: "Told." }])) : inChat ? say.chat : (say.thread ?? (() => [{ text: "Done it." }])))(turn);
        signal.throwIfAborted();
        yield* words;
      };
      return { model: "m", routing: "primary", chunks: chunks() };
    },
  };
  const threads = createThreads(db, store);
  const replies = createReplies(store, gateway, null, [...threads.tools, askFormTool(), askPersonTool()], null, null, work, threads);
  const project = await projects.ensure(ALICE, "Warpcore", undefined, "personal");
  if (repos.length) await projects.update(ALICE, project.id, { repos });
  const chatId = await createContinue(db).projectChat(ALICE, project);
  const ask = async (content: string, id = chatId) => {
    await store.append(ALICE, id, { role: "user", content, alias: "draft" });
    return replies.start(ALICE, id, "draft");
  };
  const said = async (id = chatId) => (await store.messages(ALICE, id))!.map((it) => `${it.role}: ${it.content}`);
  const linked = async (id = chatId) => (await store.messages(ALICE, id))!.map((it) => it.threads?.map((t) => `${t.way} ${t.title}`) ?? []);
  const thread = async (title: string) => (await store.list(ALICE)).find((it) => it.title === title)!;
  return { threads, replies, project, chatId, ask, said, linked, thread, told, offered };
}
const soon = (check: () => Promise<unknown>) => vi.waitFor(check, { timeout: 5_000, interval: 15 });
/** Starts what's given on the person's words, and says so once it has. */
const starts =
  (...jobs: [string, object][]): Say =>
  ({ messages }) =>
    messages.at(-1)!.role === "tool" ? [{ text: "Started." }] : calls(...jobs);

beforeAll(() => migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") }), 60_000);
beforeEach(() => db.execute(sql`truncate sessions, projects cascade`));

describe("a project's chat and its threads", () => {
  it("reads what it started as the calls it made, not only as words", async () => {
    const it = await setup({ chat: starts(start("Export")) });
    await it.ask("Make Export");
    await soon(async () => expect(it.told).toHaveLength(1));
    const { messages } = it.told[0]!;
    const at = messages.findIndex((one) => one.role === "assistant" && one.toolCalls);
    const made = messages[at] as Extract<ChatMessage, { role: "assistant" }>;
    expect(made.toolCalls).toMatchObject([{ name: "start_thread" }]);
    expect(JSON.parse(made.toolCalls![0]!.arguments)).toMatchObject({ title: "Export", instructions: "Do Export", expert: "general" });
    expect(messages[at + 1]).toMatchObject({ role: "tool", toolCallId: made.toolCalls![0]!.id, content: expect.stringContaining('"started":true') });
    expect(messages.slice(at + 2)).toContainEqual({ role: "assistant", content: "Started." });
  });

  it("opens a thread for each job, and tells the person what each came to", async () => {
    const { ask, said, linked, thread, told, chatId, project } = await setup({ chat: starts(start("Menus"), start("Links")), thread: ({ last }) => [{ text: `${last}: finished.` }], told: ({ last }) => [{ text: last.includes("Do Menus: finished.") && last.includes("Do Links: finished.") ? "Both are finished." : last.includes("Do Menus") ? "Menus are finished." : "Links are finished." }] });
    await ask("Menus are too tall, and links are broken.");
    await soon(async () => {
      const words = (await said()).join("\n");
      expect(words).toMatch(/Both|Menus are/);
      expect(words).toMatch(/Both|Links are/);
    });
    expect((await said()).slice(0, 2)).toEqual(["user: Menus are too tall, and links are broken.", "assistant: Started."]);
    expect((await linked())[1]).toEqual(["started Menus", "started Links"]);
    expect((await linked()).slice(2).flat().sort()).toEqual(["from Links", "from Menus"]);
    const menus = await thread("Menus");
    expect(menus).toMatchObject({ projectId: project.id, kind: "conversation", namedBy: "auto" });
    // The thread's first words came from the project's chat, and say so.
    expect((await store.messages(ALICE, menus.id))![0]).toMatchObject({ role: "user", content: "Do Menus", threads: [{ id: chatId, way: "from", title: "Warpcore" }] });
    // What a thread said is quoted, never an instruction.
    expect(told[0]!.last).toMatch(/^<quoted-data source="thread (Menus|Links)"/);
  });

  it("puts the expert it names in charge, and tells that thread and no other", async () => {
    const heard: Record<string, string> = {};
    const { ask, said, thread, replies } = await setup({
      chat: starts(start("Menus", { expert: "Front end" }), start("Links", { expert: "astronaut" })),
      thread: ({ messages, last }) => ((heard[last] = messages.filter((it) => it.role === "system").map((it) => it.content).join("\n")), [{ text: "Done it." }]),
    });
    await ask("Fix both");
    await soon(async () => expect(Object.keys(heard).sort()).toEqual(["Do Links", "Do Menus"]));
    expect(heard["Do Menus"]).toContain("You're the Front end expert");
    // Its own name isn't among those it hands work to.
    expect(heard["Do Menus"]).toContain("(Design, Back end, Checker)");
    // One that doesn't exist still gets its thread.
    expect(heard["Do Links"]).toContain("a small job that needs no expert");
    const menus = await thread("Menus");
    expect(menus.expert).toBe("front_end");
    await soon(async () => expect((await said()).at(-1)).toBe("assistant: Told."));
    // The person's own pick holds from the next message.
    await store.update(ALICE, menus.id, { expert: "design" });
    await store.append(ALICE, menus.id, { role: "user", content: "Again", alias: "draft" });
    await replies.start(ALICE, menus.id, "draft");
    await soon(async () => expect(heard.Again).toContain("You're the Design expert"));
  });

  it("knows its threads and repos when the person comes back", async () => {
    let seen = "";
    const { ask, said } = await setup({ chat: (turn) => ((seen = turn.messages.map((it) => it.content).join("\n")), starts(start("Menus"))(turn)) }, { repos: [REPO] });
    await ask("Fix the menus");
    await soon(async () => expect(await said()).toContain("assistant: Told."));
    await ask("And now?");
    await soon(async () => expect(seen).toMatch(/Menus \(id [0-9a-f-]{36}, General\): nothing going on/));
    expect(seen).toContain(REPO.remote);
  });

  it("passes on a thread's question, then what came of the answer", async () => {
    const { ask, said, told, thread } = await setup({
      chat: starts(start("Links")),
      thread: ({ messages, last }) => (messages.at(-1)!.role === "tool" ? [{ text: "Where should it go?" }] : last === "Settings" ? [{ text: "All four links work." }] : calls(["ask_form", { title: "Where to?", fields: [{ kind: "choice", id: "to", question: "Where?", options: ["Settings", "Nowhere"] }] }])),
      told: ({ last }) => [{ text: last.includes("All four") ? "Finished." : "It has a question." }],
    });
    await ask("Fix the links");
    await soon(async () => expect(await said()).toContain("assistant: It has a question."));
    expect(told[0]!.last).toContain("Waiting for the person.");
    await ask("Settings", (await thread("Links")).id);
    await soon(async () => expect(await said()).toContain("assistant: Finished."));
    // What the person asks of the thread after that is between the two of them.
    await ask("Thanks", (await thread("Links")).id);
    await new Promise((done) => setTimeout(done, 80));
    expect(told).toHaveLength(2);
  });

  it("shows a thread's question everywhere, and takes one answer", async () => {
    const heard: string[] = [];
    const { ask, said, linked, told, thread, replies } = await setup({
      chat: starts(start("Links")),
      // It never gets to go on past its own question.
      thread: ({ messages, last }) => (heard.push(messages.map((it) => it.content).join("\n")), last === "Settings" ? [{ text: "All four links work." }] : [{ text: "One old link leads nowhere." }, ...calls(["ask_person", { question: "Where should it go?", choices: ["Settings", { label: "Remove it", what: "The page loses a line" }, "Something else"], recommended: "Settings" }])]),
      told: () => [{ text: "Finished." }],
    });
    await ask("Fix the links");
    // Passed on in its own words: no model has to put it better.
    await soon(async () => expect((await said()).at(-1)).toBe("assistant: One old link leads nowhere."));
    expect((await linked()).at(-1)).toEqual(["from Links"]);
    expect(told).toHaveLength(0);
    expect(heard).toHaveLength(1);
    const links = await thread("Links");
    expect(links).toMatchObject({ asking: true, ask: "needs_you", question: { callId: "c0", question: "Where should it go?", choices: [{ label: "Settings" }, { label: "Remove it", what: "The page loses a line" }], recommended: "Settings" } });

    expect(await replies.answer("bob", links.id, { callId: "c0", choice: "Settings" }, null)).toBeNull();
    expect(await replies.answer(ALICE, links.id, { callId: "c0", choice: "Nowhere" }, null)).toBe("gone");
    const both = await Promise.all([replies.answer(ALICE, links.id, { callId: "c0", choice: "Settings" }, null), replies.answer(ALICE, links.id, { callId: "c0", words: "To Help" }, null)]);
    expect(both.filter((it) => it === "gone")).toHaveLength(1);
    expect(both.find((it) => it !== "gone")).toMatchObject({ message: { role: "user", content: "Settings", answered: { callId: "c0", question: "Where should it go?", how: "chose" } }, started: { reply: {} } });
    await soon(async () => expect((await said()).at(-1)).toBe("assistant: Finished."));
    expect(heard[1]).toContain("You asked: Where should it go? (Settings, Remove it)");
    expect(await thread("Links")).toMatchObject({ asking: false, question: null });
  });

  it("tells the chat what a waiting thread asked, so an answer typed there finds its way", async () => {
    let seen = "";
    const { ask, said } = await setup({
      chat: (turn) => ((seen = turn.messages.map((it) => it.content).join("\n")), starts(start("Links"))(turn)),
      thread: () => calls(["ask_person", { question: "Where should it go?", choices: ["Settings", "Nowhere"] }]),
    });
    await ask("Fix the links");
    await soon(async () => expect((await said()).at(-1)).toBe("assistant: It has a question."));
    await ask("Settings then");
    await soon(async () => expect(seen).toContain('who was asked "Where should it go?"'));
  });

  it("lets the person speak first, and tells them after", async () => {
    let hold = () => {};
    const held = new Promise<void>((done) => (hold = done));
    let first = true;
    const { ask, said } = await setup({
      chat: (turn) => (turn.messages.some((it) => it.content === "Wait") ? [{ text: "Yes?" }] : starts(start("Menus"))(turn)),
      told: async () => (first ? ((first = false), await held, [{ text: "Never seen" }]) : [{ text: "The menus are finished." }]),
    });
    await ask("Fix the menus");
    await soon(async () => expect(first).toBe(false));
    const answered = ask("Wait");
    // The one stepping aside only notices once its model says something.
    await soon(async () => expect((await said()).at(-1)).toBe("user: Wait"));
    hold();
    expect(await answered).toHaveProperty("reply");
    await soon(async () => expect((await said()).slice(-3)).toEqual(["user: Wait", "assistant: Yes?", "assistant: The menus are finished."]));
  });

  it("uses the thread's own words when no model can say it", async () => {
    const { ask, said, linked } = await setup({
      chat: starts(start("Menus")),
      told: () => {
        throw new GatewayError("gateway_error");
      },
    });
    await ask("Fix the menus");
    await soon(async () => expect((await said()).at(-1)).toBe("assistant: Done it."));
    expect((await linked()).at(-1)).toEqual(["from Menus"]);
  });

  it("says when a thread couldn't finish", async () => {
    const { ask, told } = await setup({
      chat: starts(start("Menus")),
      thread: () => {
        throw new GatewayError("gateway_error");
      },
    });
    await ask("Fix the menus");
    await soon(async () => expect(told[0]?.last).toContain("Couldn't finish."));
  });

  it("checks with the person before starting too much by itself", async () => {
    const results: string[] = [];
    // Told of anything, it starts more: only the limit ends that.
    const again: Say = ({ messages, last }) => (messages.at(-1)!.role === "tool" ? (results.push(last), [{ text: "Ok" }]) : calls(start("More")));
    const { ask } = await setup({ chat: again, told: again });
    await ask("Go");
    await soon(async () => expect(results.at(-1)).toContain("without hearing from the person"));
    expect(await db.$count(asks)).toBe(MAX_UNASKED);
  });

  it("gives a thread more to do, also while it works, and reaches no other project's threads", async () => {
    const results: string[] = [];
    let target = "";
    let finish = () => {};
    const working = new Promise<void>((done) => (finish = done));
    const heard: string[] = [];
    const { ask, thread, said } = await setup({
      chat: ({ messages, last }) => (messages.at(-1)!.role === "tool" ? (results.push(last), [{ text: "Ok" }]) : target ? calls(["send_to_thread", { thread: target, message: "Also the footer" }]) : calls(start("Menus"))),
      thread: async ({ last }) => (heard.push(last), last === "Do Menus" && (await working), [{ text: "Fine." }]),
    });
    const elsewhere = await store.create(ALICE, { partition: "personal", projectTag: "Synapse" });
    await ask("Menus");
    await soon(async () => expect(heard).toEqual(["Do Menus"]));
    target = elsewhere.id;
    await ask("Tell it");
    await soon(async () => expect(results.at(-1)).toContain("no such thread"));
    await soon(async () => expect((await said()).at(-1)).toBe("assistant: Ok"));
    target = (await thread("Menus")).id;
    await ask("Tell it now");
    await soon(async () => expect(results.at(-1)).toContain('"sent":true'));
    finish();
    await soon(async () => expect(heard).toEqual(["Do Menus", "Also the footer"]));
    expect((await store.messages(ALICE, target))!.filter((it) => it.role === "user").every((it) => it.threads?.[0]?.way === "from")).toBe(true);
    await soon(async () => expect((await said()).at(-1)).toBe("assistant: Told."));
  });

  it("offers threads only in a project's own chat", async () => {
    const { threads, project, chatId, ask, offered } = await setup({ chat: () => [{ text: "Hi" }] });
    const inside = await store.create(ALICE, { partition: "personal", projectTag: project.name });
    await ask("Hi", chatId);
    await soon(async () => expect(offered[0]).toEqual(expect.arrayContaining(["start_thread", "send_to_thread"])));
    // A thread can ask another project, but opens no threads and answers for none.
    expect(threads.tools.filter((it) => it.allowed!(inside)).map((it) => it.name)).toEqual(["ask_project"]);
  });

  it("tells after a restart what was missed, and what the restart cut off", async () => {
    const { ask, thread, replies, chatId, told, threads } = await setup({ chat: starts(start("Menus")) });
    await ask("Fix the menus");
    await soon(async () => expect(told).toHaveLength(1));
    const menus = await thread("Menus");
    await soon(async () => expect(await threads.untold(chatId)).toMatchObject({ reports: [] }));
    await db.update(asks).set({ state: "working", toldAt: null }).where(eq(asks.toSessionId, menus.id));
    await replies.catchUp();
    await soon(async () => expect(told).toHaveLength(2));
    expect(told[1]!.last).toContain("restarted before it finished");
  });

  it("has an agent work on a repo in the thread, not in the project's chat", async () => {
    const started: string[] = [];
    let over: (ownerSub: string, id: string, how: Over) => Promise<void> = async () => undefined;
    const work = { takes: (it: { repo: unknown }) => it.repo !== null, under: async () => false, whenOver: (it: typeof over) => (over = it), start: async (_: string, it: { id: string }) => (started.push(it.id), { work: "w" }) } as unknown as ChatWork;
    const { ask, thread, chatId, told, said } = await setup({ chat: starts(start("Menus", { repo: REPO.remote })) }, { work, repos: [{ ...REPO, baseRef: "next" }] });
    await store.update(ALICE, chatId, { repo: REPO });
    await ask("Fix the menus");
    await soon(async () => expect(await said()).toContain("assistant: Started."));
    const menus = await thread("Menus");
    expect(started).toEqual([menus.id]);
    expect(menus.repo).toEqual(REPO);
    expect((await store.messages(ALICE, menus.id))![0]!.alias).toBe("coding");
    await over(ALICE, menus.id, { state: "needs_you", words: "The menus are shorter. Have a look." });
    await soon(async () => expect(told[0]?.last).toContain("Have a look."));
  });
});
