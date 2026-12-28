import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import type { BrainProvider, Identity } from "@warpcore/contracts";
import { createMemoryBrain } from "../brain/memory";
import type { Brains } from "../brain/service";
import type { Db } from "../db/client";
import { sessions } from "../db/schema";
import type { ChatMessage, Gateway } from "../gateway";
import { createProjectStore } from "../projects/store";
import { createReplies, sourcesBlock } from "./replies";
import { createSessionStore } from "./store";
import { createThreads } from "./threads";

const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const store = createSessionStore(db);
const projects = createProjectStore(db);
const ADA: Identity = { sub: "ada", email: "ada@example.com" };

beforeAll(async () => {
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
}, 30_000);

/** A gateway that answers "ok" at once and keeps what each reply was sent. */
function answering() {
  const sent: ChatMessage[][] = [];
  const gateway: Gateway = {
    aliases: () => [{ alias: "general", description: "general", model: "ollama_chat/qwen3.6:35b", fallback: null as never }],
    spend: async () => null,
    stream: async (_alias, messages) => {
      const own = messages[0]?.role === "system" && /^(Name this conversation|Summarise this stretch)/.test(messages[0].content);
      if (!own) sent.push(messages);
      return { model: "fake", routing: "primary", chunks: (async function* () { yield { text: own ? "A name" : "ok" }; })() };
    },
  };
  return { gateway, sent };
}

async function seeded(projectId: string): Promise<BrainProvider> {
  const brain = createMemoryBrain();
  const put = async (scope: string | null, path: string, text: string) => brain.apply((await brain.propose({ projectId: scope, path, after: text })).id);
  await put(projectId, "notes/deploy.md", "Deploys go through the helper on Unraid.");
  await put("another-project", "notes/deploy.md", "Deploys go to the phone build lane.");
  await put(null, "memory/me.md", "Ada prefers deploys on Fridays.");
  return brain;
}

/** One person's chat, in a project or not, answered once. What the model was sent and what was kept come back. */
async function answer(question: string, { inProject, brain }: { inProject: boolean; brain?: (projectId: string) => Promise<BrainProvider> | BrainProvider }) {
  const project = await projects.ensure(ADA.sub, `Board ${Math.random()}`);
  const made = await store.create(ADA.sub, { title: "Deploys", partition: "personal" });
  if (inProject) await db.update(sessions).set({ projectId: project.id }).where(eq(sessions.id, made.id));
  await store.append(ADA.sub, made.id, { role: "user", content: question });
  const { gateway, sent } = answering();
  const provider = brain ? await brain(project.id) : await seeded(project.id);
  const brains: Brains = { for: (who) => (who.sub === ADA.sub ? provider : createMemoryBrain()) };
  const replies = createReplies(store, gateway, brains);
  const started = await replies.start(ADA.sub, made.id, "general", ADA);
  expect("reply" in started).toBe(true);
  await expect.poll(async () => (await store.messages(ADA.sub, made.id))!.at(-1)?.role, { timeout: 5000 }).toBe("assistant");
  const kept = (await store.messages(ADA.sub, made.id))!.at(-1)!;
  return { prompt: sent[0]!, kept, projectId: project.id };
}

describe("cited sources in a reply (T2.6)", () => {
  it("gives a project chat its project's notes, quoted, and keeps them on the answer", async () => {
    const { prompt, kept, projectId } = await answer("How do deploys go?", { inProject: true });
    const block = prompt.find((m) => m.content.includes('source="brain note"'));
    expect(block?.content).toContain("[1] notes/deploy.md, lines 1–1:\nDeploys go through the helper on Unraid.");
    // Just before the person's question, as quoted data.
    expect(prompt.at(-2)).toBe(block);
    expect(prompt.at(-1)?.content).toBe("How do deploys go?");
    expect(kept.sources?.map((s) => [s.projectId, s.path])).toEqual([[projectId, "notes/deploy.md"]]);
  });

  it("never gives a project chat another project's notes, or the person's own", async () => {
    const { kept } = await answer("How do deploys go?", { inProject: true });
    expect(kept.sources?.every((s) => s.text !== "Deploys go to the phone build lane.")).toBe(true);
    expect(kept.sources?.some((s) => s.projectId === null)).toBe(false);
  });

  it("adds the notes of a project that lets this one read them, under its name", async () => {
    const board = await projects.ensure(ADA.sub, "Lender");
    const reader = await projects.ensure(ADA.sub, "Reader");
    const threads = createThreads(db, store);
    const brain = await seeded(reader.id);
    await brain.apply((await brain.propose({ projectId: board.id, path: "notes/lanes.md", after: "Deploys from Lender go at night." })).id);
    const ask = async () => {
      const made = await store.create(ADA.sub, { title: "Deploys", partition: "personal" });
      await db.update(sessions).set({ projectId: reader.id }).where(eq(sessions.id, made.id));
      await store.append(ADA.sub, made.id, { role: "user", content: "How do deploys go?" });
      const { gateway, sent } = answering();
      await createReplies(store, gateway, { for: () => brain }, [], null, null, null, threads).start(ADA.sub, made.id, "general", ADA);
      await expect.poll(async () => (await store.messages(ADA.sub, made.id))!.at(-1)?.role, { timeout: 5000 }).toBe("assistant");
      return { said: sent[0]!.map((m) => m.content).join("\n"), sources: (await store.messages(ADA.sub, made.id))!.at(-1)!.sources };
    };
    expect((await ask()).said).not.toContain("at night");
    await threads.between.link(ADA.sub, board.id, reader.id, { reads: true });
    const { said, sources } = await ask();
    expect(said).toContain("[2] Lender: notes/lanes.md, lines 1–1:\nDeploys from Lender go at night.");
    expect(sources?.map((it) => [it.projectId, it.project])).toEqual([[reader.id, undefined], [board.id, "Lender"]]);
    await threads.between.link(ADA.sub, board.id, reader.id, { reads: false });
    expect((await ask()).said).not.toContain("at night");
  });

  it("gives a chat in no project the person's own notes only", async () => {
    const { kept } = await answer("When are deploys?", { inProject: false });
    expect(kept.sources?.map((s) => [s.projectId, s.path])).toEqual([[null, "memory/me.md"]]);
  });

  it("sends nothing extra and keeps no sources when no note answers", async () => {
    const { prompt, kept } = await answer("What's a good name for a cat?", { inProject: true });
    expect(prompt.some((m) => m.content.includes('source="brain note"'))).toBe(false);
    expect(kept.sources).toBeNull();
  });

  it("still answers when the notes can't be read", async () => {
    const broken = () => ({ ...createMemoryBrain(), context: async () => Promise.reject(new Error("disk gone")) });
    const { kept } = await answer("How do deploys go?", { inProject: true, brain: broken });
    expect(kept.content).toBe("ok");
    expect(kept.sources).toBeNull();
  });

  it("numbers each source with where it is", () => {
    const block = sourcesBlock([
      { itemId: "n-1", projectId: null, path: "a.md", lines: { from: 2, to: 4 }, text: "two\nthree\nfour", hash: "h" },
      { itemId: "n-2", projectId: null, path: "b.md", lines: { from: 1, to: 1 }, text: "one", hash: "h" },
    ]);
    expect(block).toBe("[1] a.md, lines 2–4:\ntwo\nthree\nfour\n\n[2] b.md, lines 1–1:\none");
  });
});
