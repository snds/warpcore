import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { Identity } from "@warpcore/contracts";
import { questionIn } from "@warpcore/contracts/question";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../db/client";
import { asks, experts as expertTable, sessions, skillOffers } from "../db/schema";
import type { ChatMessage, Gateway, GatewayChunk } from "../gateway";
import { createContinue } from "../projects/continue";
import { createProjectStore } from "../projects/store";
import { createSkills, type FoundSkill } from "../workspace/skills";
import { createReplies } from "./replies";
import { createSessionStore } from "./store";
import { createThreads } from "./threads";

const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const store = createSessionStore(db);
const OWNER = { sub: "alice", email: "a@example.com" } as Identity;
const REPO = { remote: "https://github.com/ana/workspace", baseRef: "main" };
beforeAll(() => migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") }), 60_000);
beforeEach(async () => {
  await db.delete(skillOffers);
  await db.delete(expertTable);
});

const skill = (name: string, about: string): FoundSkill => ({ name, about, path: `03-skills/${name}/SKILL.md` });
const OFFER = (ongoing: boolean, field = "Sound") => ["offer_skills", { field, covers: "Music, effects, and how they mix", how_often: ongoing ? "ongoing" : "now_and_then" }] as const;

/** A project whose chat makes these calls, one a round, each time the person speaks. */
async function world({ repo = REPO as typeof REPO | null, partition = "personal" as "personal" | "work" } = {}) {
  const shelf = [skill("garden", "Plants and beds")];
  let clock = 0;
  const left: (readonly [string, object])[] = [];
  const seen: { system: string; messages: ChatMessage[]; tools: string[] }[] = [];
  const gateway: Gateway = {
    aliases: () => [{ alias: "draft", description: "", model: "ollama_chat/m", fallback: "m" }],
    spend: async () => null,
    stream: async (_alias, messages: ChatMessage[], _signal, options) => {
      const system = messages.filter((one) => one.role === "system").map((one) => one.content).join("\n");
      seen.push({ system, messages, tools: options?.tools?.map((one) => one.name) ?? [] });
      const next = system.includes("This chat runs one of") && !system.includes("threads have stopped") ? left.shift() : undefined;
      const chunks = async function* (): AsyncGenerator<GatewayChunk> {
        if (next) yield { toolCalls: [{ id: `c${seen.length}`, name: next[0], arguments: JSON.stringify(next[1]) }] };
        else yield { text: "Done." };
      };
      return { model: "m", routing: "primary", chunks: chunks() };
    },
  };
  const project = await createProjectStore(db).ensure(OWNER.sub, `Game ${Math.random()}`, undefined, partition);
  const chat = await createContinue(db).projectChat(OWNER.sub, project);
  // Every look is a fresh one.
  const skills = createSkills({ list: async () => [...shelf], read: async () => "---\nname: x\n---\nMix for phones." }, () => (clock += 120_000));
  const threads = createThreads(db, store, undefined, { skills, mayUse: (it) => it.sub === OWNER.sub, repo: async () => repo });
  const replies = createReplies(store, gateway, null, threads.tools, null, null, null, threads);
  const all = async () => (await store.messages(OWNER.sub, chat))!;
  const quiet = () => vi.waitFor(async () => {
    expect(replies.active(OWNER.sub, chat)).toBeNull();
    expect((await all()).at(-1)!.role).toBe("assistant");
  });
  const say = async (...calls: (readonly [string, object])[]) => {
    left.push(...calls);
    await store.append(OWNER.sub, chat, { role: "user", content: "A creaking door", alias: "draft" });
    await replies.start(OWNER.sub, chat, "draft", OWNER);
    await quiet();
    return (await all()).at(-1)!;
  };
  const answer = async (given: { choice: string } | { words: string }) => {
    const callId = questionIn((await all()).at(-1)!.toolCalls)!.callId;
    const result = await replies.answer(OWNER.sub, chat, { callId, ...given }, OWNER);
    await quiet();
    return result;
  };
  const offers = () => db.select().from(skillOffers);
  const threadsMade = () => db.select().from(sessions).where(eq(sessions.projectId, project.id)).then((rows) => rows.filter((one) => one.kind === "conversation"));
  return { chat, shelf, threads, replies, seen, say, answer, all, quiet, offers, threadsMade };
}

describe("making skills for a field that has none", () => {
  it("asks at once when the project is about the field, and stops there", async () => {
    const { say, offers } = await world();
    const said = await say(OFFER(true));
    expect(questionIn(said.toolCalls)).toMatchObject({ question: "There are no skills for Sound yet. Make some?", choices: [{ label: "Make them" }, { label: "Not now" }] });
    expect(await offers()).toMatchObject([{ field: "Sound", state: "asked", needed: 1 }]);
  });

  it("asks only the third time a field is needed when the project isn't about it", async () => {
    const { say, offers } = await world();
    for (const field of ["Sound", "Music"]) expect(questionIn((await say(OFFER(false, field))).toolCalls)).toBeNull();
    expect(await offers()).toMatchObject([{ needed: 2, state: "counting" }]);
    expect(questionIn((await say(OFFER(false))).toolCalls)).not.toBeNull();
  });

  it("doesn't ask again after Not now, and the job goes on", async () => {
    const { say, answer, offers, seen, threadsMade } = await world();
    await say(OFFER(true));
    const before = seen.length;
    await answer({ choice: "Not now" });
    expect(seen.length).toBeGreaterThan(before);
    expect(await offers()).toMatchObject([{ state: "declined" }]);
    expect(questionIn((await say(OFFER(true))).toolCalls)).toBeNull();
    expect(await threadsMade()).toHaveLength(0);
  });

  it("takes a question back as neither yes nor no", async () => {
    const { say, answer, offers, threadsMade } = await world();
    await say(OFFER(true));
    await answer({ words: "OK, but what would it cost?" });
    expect(await offers()).toMatchObject([{ state: "counting" }]);
    expect(await threadsMade()).toHaveLength(0);
    expect(questionIn((await say(OFFER(false))).toolCalls)).not.toBeNull();
  });

  it("makes them in the workspace's own repo, then adds the expert once they're in", async () => {
    const { say, answer, offers, threadsMade, replies, threads, shelf, all, quiet, chat, seen } = await world();
    await say(OFFER(true));
    await answer({ words: "Yes, for small phones" });
    const [thread] = await threadsMade();
    expect(thread).toMatchObject({ repoRemote: REPO.remote, title: "Make skills for Sound", expert: "general" });
    const job = (await store.messages(OWNER.sub, thread!.id))!.find((one) => one.role === "user")!.content;
    expect(job).toContain("What you remember is never a source");
    expect(job).toContain("for small phones");
    expect((await all()).some((one) => one.threads?.some((link) => link.id === thread!.id && link.way === "started"))).toBe(true);
    await vi.waitFor(async () => expect((await db.select().from(asks).where(eq(asks.fromSessionId, chat)))[0]!.toldAt).not.toBeNull());
    await quiet();

    // Something else that's new doesn't count.
    shelf.push(skill("tax", "Yearly tax returns"));
    await replies.checkAsks();
    expect(await threads.experts.list(OWNER.sub)).toEqual([]);

    shelf.push(skill("sound-design", "Sound: music and effects"));
    const before = seen.length;
    await replies.checkAsks();
    await quiet();
    const [expert] = await threads.experts.list(OWNER.sub);
    expect(expert).toMatchObject({ name: "Sound", covers: "Music, effects, and how they mix", skills: ["sound-design"] });
    expect((await all()).find((one) => one.toolCalls?.some((call) => call.name === "add_expert"))!.content).toBe("The skills you approved are in, so there's a Sound expert now.");
    expect(await offers()).toMatchObject([{ state: "made" }]);
    // The chat hears it can go on, once.
    await vi.waitFor(() => expect(seen.slice(before).some((one) => one.messages.some((m) => String(m.content).includes("it can start now with the Sound expert")))).toBe(true));
    const count = (await all()).length;
    await replies.checkAsks();
    expect((await all()).length).toBe(count);
  });

  it("may ask again once making them failed", async () => {
    const { say, answer, quiet } = await world();
    await say(OFFER(true));
    await answer({ choice: "Make them" });
    await vi.waitFor(async () => expect((await db.select().from(asks).where(eq(asks.state, "working"))).length).toBe(0));
    await quiet();
    expect(questionIn((await say(OFFER(true))).toolCalls)).toBeNull();
    await db.update(asks).set({ state: "failed", toldAt: new Date() });
    expect(questionIn((await say(OFFER(false))).toolCalls)).not.toBeNull();
  });

  it("counts a skill that was here and now covers the field", async () => {
    const { say, answer, replies, threads, shelf, quiet } = await world();
    await say(OFFER(true));
    await answer({ choice: "Make them" });
    await vi.waitFor(async () => expect((await db.select().from(asks)).every((one) => one.state !== "working")).toBe(true));
    await quiet();
    shelf[0] = skill("garden", "Plants, beds, and sound outdoors");
    await replies.checkAsks();
    expect(await threads.experts.list(OWNER.sub)).toMatchObject([{ skills: ["garden"] }]);
  });

  it("isn't offered without a repo to keep them in, in work projects, or when there are skills already", async () => {
    for (const how of [{ repo: null }, { partition: "work" as const }]) {
      const { say, seen } = await world(how);
      await say();
      expect(seen.some((one) => one.tools.includes("offer_skills"))).toBe(false);
    }
    const { say, seen } = await world();
    expect(questionIn((await say(OFFER(true, "Garden"))).toolCalls)).toBeNull();
    expect(seen.some((it) => it.messages.some((one) => String(one.content).includes("There are skills for this: garden")))).toBe(true);
  });

  it("points a start without the right expert at the question, once", async () => {
    // General is a way around it, unless what the job takes is asked for by itself.
    for (const who of [{ expert: "Sound" }, { expert: "general", field: "Sound" }]) {
      const { say, seen, threadsMade } = await world();
      const start = ["start_thread", { title: "Door creak", instructions: "Make a creak.", ...who }] as const;
      await say(start);
      expect(seen.some((it) => it.messages.some((one) => String(one.content).includes("no skills to make one from")))).toBe(true);
      expect(await threadsMade()).toHaveLength(0);
      await say(start);
      expect(await threadsMade()).toHaveLength(1);
    }
    for (const field of ["Any", "Front end"]) {
      const { say, threadsMade } = await world();
      await say(["start_thread", { title: "Door creak", instructions: "Make a creak.", expert: "general", field }]);
      expect(await threadsMade()).toHaveLength(1);
    }
  });
});
