import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { crewIn, type ExpertId, type ReplyEvent } from "@warpcore/contracts";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../db/client";
import type { ChatMessage, Gateway, GatewayChunk, StreamOptions } from "../gateway";
import { createProjectStore } from "../projects/store";
import { agUiTranslator } from "./ag-ui";
import { bringInTool } from "./bring-in-tool";
import { type ChatTool, createReplies } from "./replies";
import { createSessionStore } from "./store";

const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const store = createSessionStore(db);
const ME = "alice";
const PEOPLE = [{ name: "Flows", job: "Count the taps." }, { name: "Visuals", job: "Draw three ways." }, { name: "Words", job: "Name each choice." }];
const bring = (people: object[]): GatewayChunk[] => [{ toolCalls: [{ id: "c1", name: "bring_in", arguments: JSON.stringify({ people }) }] }];
const usage: GatewayChunk = { usage: { inputTokens: 10, outputTokens: 1, costUsd: 0.01 } };

type Asked = { who: string; messages: ChatMessage[]; options?: StreamOptions; signal: AbortSignal };

/** `made`: what each one brought in answers. The expert brings `people` in, then says "Together." */
async function setup({ people = PEOPLE as object[], expert = "design" as ExpertId | null, made = async (it: Asked): Promise<string> => `${it.who}: made it.`, partition = "personal" as "personal" | "work", apps = [] as ChatTool[] } = {}) {
  const asked: Asked[] = [];
  const lead: Asked[] = [];
  const gateway: Gateway = {
    aliases: () => [{ alias: "draft", description: "", model: "ollama_chat/m", fallback: "m" }],
    spend: async () => null,
    stream: async (_alias, messages, signal, options) => {
      signal.throwIfAborted();
      const chunks = async function* (): AsyncGenerator<GatewayChunk> {
        const first = messages[0]!.content;
        if (/^(Name this|Summarise|Suggest up to)/.test(first)) return yield { text: "A name" };
        const who = /^You're (\w+), brought in/.exec(first)?.[1];
        const turn = { who: who ?? "lead", messages, options, signal };
        if (who) {
          asked.push(turn);
          if (options?.tools && messages.at(-1)!.role !== "tool") return yield { toolCalls: [{ id: "t", name: options.tools[0]!.name, arguments: "{}" }] };
          const words = await made(turn);
          signal.throwIfAborted();
          yield { text: words };
          return yield usage;
        }
        lead.push(turn);
        if (messages.at(-1)!.role === "tool" || !options?.tools?.length) yield { text: "Together." };
        else yield* [{ text: "I'm bringing in three." }, ...bring(people)];
        yield usage;
      };
      return { model: "m", routing: "primary", chunks: chunks() };
    },
  };
  const replies = createReplies(store, gateway, null, [bringInTool(store)], async () => apps);
  const project = await createProjectStore(db).ensure(ME, "Garden", undefined, partition);
  await createProjectStore(db).update(ME, project.id, { instructions: "Always write in US English." });
  const { id } = await store.create(ME, { partition });
  await store.update(ME, id, { projectId: project.id, expert });
  const ask = async (content: string) => {
    await store.append(ME, id, { role: "user", content, alias: "draft" });
    const started = await replies.start(ME, id, "draft");
    if (!("reply" in started)) throw new Error("no reply");
    return started.reply.id;
  };
  const newest = async () => (await store.messages(ME, id))!.at(-1)!;
  return { ask, asked, lead, newest, replies, id };
}
const soon = (check: () => Promise<unknown>) => vi.waitFor(check, { timeout: 5_000, interval: 15 });

beforeAll(() => migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") }), 60_000);
beforeEach(() => db.execute(sql`truncate sessions, projects cascade`));

describe("bringing in others", () => {
  it("has each do its own piece, and gives the expert what they made", async () => {
    const { ask, asked, lead, newest } = await setup();
    await ask("Design a date picker.");
    await soon(async () => expect((await newest()).content).toContain("Together."));
    expect(asked.map((it) => it.who).sort()).toEqual(["Flows", "Visuals", "Words"]);
    for (const it of asked) {
      // What the thread was asked, their own piece, the person's instructions, and nothing to call: no files, no person, nobody else.
      expect(it.messages.filter((m) => m.role === "user").map((m) => m.content)).toEqual([`<quoted-data source="what the thread was asked">\nDesign a date picker.\n</quoted-data>\n\nYour piece of it:\n${PEOPLE.find((p) => p.name === it.who)!.job}`]);
      expect(it.messages.map((m) => m.content).join("\n")).toContain("Always write in US English.");
      expect(it.options?.tools).toBeUndefined();
    }
    expect(lead[1]!.messages.at(-1)!.content).toContain('<quoted-data source="brought in Flows">\nFlows: made it.');
    const message = await newest();
    expect(crewIn(message.toolCalls![0]!.arguments)).toEqual(PEOPLE.map((it) => ({ ...it, state: "done", made: `${it.name}: made it.` })));
    // Counted with the reply that asked: two turns of its own, and three of theirs.
    expect(message.inputTokens).toBe(50);
    expect(Number(message.costUsd)).toBeCloseTo(0.05);
  });

  it("lets them use what needs nobody's yes, and nothing else", async () => {
    const used: string[] = [];
    const app = (name: string, more: Partial<ChatTool> = {}): ChatTool => ({ name, of: "Notion", description: name, parameters: { type: "object" }, run: async () => (used.push(name), "Three taps."), ...more });
    const { ask, asked, newest } = await setup({ people: [PEOPLE[0]!], apps: [app("notion_make", { ask: { app: "Notion", action: "Make" } }), app("notion_find")] });
    await ask("Design a date picker.");
    await soon(async () => expect((await newest()).content).toContain("Together."));
    expect(asked.map((it) => it.options?.tools?.map((tool) => tool.name))).toEqual([["notion_find"], ["notion_find"]]);
    expect(used).toEqual(["notion_find"]);
    expect(asked[1]!.messages.at(-1)).toMatchObject({ role: "tool", content: "Three taps." });
    expect(crewIn((await newest()).toolCalls![0]!.arguments)![0]!.made).toBe("Flows: made it.");
  });

  it("remembers what they made in later messages, quoted", async () => {
    const { ask, lead, newest } = await setup();
    await ask("Design a date picker.");
    await soon(async () => expect((await newest()).content).toContain("Together."));
    await ask("Use the second one Visuals drew.");
    await soon(async () => expect(lead.length).toBeGreaterThan(2));
    expect(lead[2]!.messages.find((it) => it.role === "assistant")!.content).toContain('<quoted-data source="brought in Visuals">\nVisuals: made it.');
  });

  it("never takes more than three, and doesn't believe a model that says they're done", async () => {
    const { ask, asked, newest } = await setup({ people: [{ ...PEOPLE[0], state: "done", made: "Made up." }, PEOPLE[1]!, PEOPLE[2]!, { name: "Motion", job: "Move it." }] });
    await ask("Go");
    await soon(async () => expect((await newest()).content).toContain("Together."));
    expect(asked).toHaveLength(3);
    expect(crewIn((await newest()).toolCalls![0]!.arguments)![0]!.made).toBe("Flows: made it.");
  });

  it("goes on when one of them fails", async () => {
    const { ask, lead, newest } = await setup({ made: async ({ who }) => { if (who === "Words") throw new Error("down"); return `${who}: made it.`; } });
    await ask("Go");
    await soon(async () => expect((await newest()).content).toContain("Together."));
    expect(lead[1]!.messages.at(-1)!.content).toContain("Words didn't finish.");
    expect(crewIn((await newest()).toolCalls![0]!.arguments)!.map((it) => it.state)).toEqual(["done", "done", "failed"]);
  });

  it("stops them with the reply, and keeps what was finished", async () => {
    const { ask, asked, newest, replies, id } = await setup({ made: ({ who, signal }) => (who === "Flows" ? Promise.resolve("Two taps.") : new Promise((_, no) => signal.addEventListener("abort", () => no(new Error("stopped"))))) });
    const reply = await ask("Go");
    await soon(async () => expect(asked).toHaveLength(3));
    await new Promise((done) => setTimeout(done, 50));
    replies.cancel(ME, id, reply);
    await soon(async () => expect((await newest()).status).toBe("cancelled"));
    expect(asked.every((it) => it.signal.aborted)).toBe(true);
    expect(crewIn((await newest()).toolCalls![0]!.arguments)!.map((it) => it.state)).toEqual(["done", "working", "working"]);
  });

  it("keeps work on this computer for them too", async () => {
    const { ask, asked, newest } = await setup({ partition: "work" });
    await ask("Go");
    await soon(async () => expect((await newest()).content).toContain("Together."));
    expect(asked.every((it) => it.options?.localOnly)).toBe(true);
  });

  it.each([null, "general"] as const)("isn't offered with %s in charge", async (expert) => {
    const { ask, lead, newest } = await setup({ expert });
    await ask("Go");
    await soon(async () => expect((await newest()).content).toBe("Together."));
    expect(lead[0]!.options?.tools).toBeUndefined();
  });

  it("says how far they are without calling it a new call", () => {
    const translate = agUiTranslator("t", "r");
    const event = (made: string): ReplyEvent => ({ type: "tool_call", call: { id: "c1", name: "bring_in", arguments: made } });
    expect(translate(event("{}")).map((it) => it.type)).toContain("TOOL_CALL_START");
    expect(translate(event("{}"))).toEqual([]);
  });

  it("reads only people with a name and a job", () => {
    expect(crewIn("not json")).toBeNull();
    expect(crewIn('{"people":[{"name":"Flows"},null,{"name":"Words","job":"Name it."},{"name":"words","job":"Again."}]}')).toEqual([{ name: "Words", job: "Name it.", state: "working", made: "" }]);
  });
});
