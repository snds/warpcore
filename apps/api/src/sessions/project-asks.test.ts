import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { Hono } from "hono";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccessVariables } from "../access";
import type { Db } from "../db/client";
import { projectAsks } from "../db/schema";
import { GatewayError, type ChatMessage, type Gateway, type GatewayChunk } from "../gateway";
import { createContinue } from "../projects/continue";
import { createProjectStore } from "../projects/store";
import { askPersonTool } from "./ask-person-tool";
import { projectAskRoutes } from "./project-ask-routes";
import { MAX_UNPRESSED } from "./project-asks";
import { createReplies } from "./replies";
import { createSessionStore } from "./store";
import { createThreads } from "./threads";

const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const store = createSessionStore(db);
const projects = createProjectStore(db);
const ALICE = "alice";

/** `job`: what the turn is for: the person's or a thread's words, another project's ask, or news of something that ended. */
type Turn = { where: string; job: "words" | "asked" | "answer" | "report"; last: string; all: string; afterTool: string | null };
type Say = (turn: Turn) => GatewayChunk[] | Promise<GatewayChunk[]>;
const text = (words: string): GatewayChunk[] => [{ text: words }];
let nth = 0;
const call = (name: string, args: object): GatewayChunk[] => [{ toolCalls: [{ id: `c${++nth}`, name, arguments: JSON.stringify(args) }] }];
const soon = (check: () => Promise<unknown>) => vi.waitFor(check, { timeout: 5_000, interval: 15 });

/** Two projects or more, each chat speaking by `say`, told apart by a word in the project's instructions. */
async function setup(names: string[], say: Say) {
  const turns: Turn[] = [];
  const gateway: Gateway = {
    aliases: () => [{ alias: "draft", description: "", model: "ollama_chat/m", fallback: "m" }],
    spend: async () => null,
    stream: async (_alias, messages: ChatMessage[], signal) => {
      const all = messages.map((it) => it.content).join("\n");
      const chunks = async function* (): AsyncGenerator<GatewayChunk> {
        if (/^(Name this|Summarise|Suggest up to)/.test(messages[0]!.content)) return yield { text: "A name" };
        const system = messages.filter((it) => it.role === "system").map((it) => it.content).join("\n");
        const spoken = messages.filter((it) => it.role === "user");
        const turn: Turn = {
          where: (/I am (\w+)/.exec(system)?.[1] ?? "?") + (system.includes("This chat runs one of") ? "" : " thread"),
          job: system.includes("asked another project has ended") ? "answer" : system.includes("threads have stopped") ? "report" : system.includes("asks this one for something") ? "asked" : "words",
          last: spoken.at(-1)!.content,
          all,
          afterTool: messages.at(-1)!.role === "tool" ? messages.at(-1)!.content : null,
        };
        turns.push(turn);
        const words = await say(turn);
        signal.throwIfAborted();
        yield* words;
      };
      return { model: "m", routing: "primary", chunks: chunks() };
    },
  };
  const chatOf = async (sub: string, id: string) => {
    const project = await projects.get(sub, id);
    return project && createContinue(db).projectChat(sub, project);
  };
  const threads = createThreads(db, store, chatOf);
  const replies = createReplies(store, gateway, null, [...threads.tools, askPersonTool()], null, null, null, threads);
  const ids: Record<string, { project: string; chat: string }> = {};
  for (const name of names) {
    const project = await projects.ensure(ALICE, name, undefined, "personal");
    await projects.update(ALICE, project.id, { instructions: `I am ${name}` });
    ids[name] = { project: project.id, chat: (await chatOf(ALICE, project.id))! };
  }
  const tell = async (sessionId: string, content: string) => {
    await store.append(ALICE, sessionId, { role: "user", content, alias: "draft" });
    return replies.start(ALICE, sessionId, "draft");
  };
  const said = async (sessionId: string) => (await store.messages(ALICE, sessionId))!.map((it) => `${it.role}: ${it.content}`);
  const asksOf = async (sessionId: string) => (await threads.between.list(ALICE, sessionId))!;
  const row = async (sessionId: string) => (await store.list(ALICE)).find((it) => it.id === sessionId)!;
  return { between: threads.between, threads, replies, ids, tell, said, asksOf, row, turns };
}
/** Asks once, says a word after, and goes on with the answer. */
const asks = (project: string, message = "Can menus have a compact size?"): Say => ({ job, afterTool }) =>
  job === "answer" ? text("Switched the menus to it.") : afterTool ? text("Meanwhile, the spacing.") : call("ask_project", { project, message });

beforeAll(() => migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") }), 60_000);
beforeEach(() => db.execute(sql`truncate sessions, projects cascade`));

describe("one project asking another", () => {
  it("goes only once the person allows it, and the answer comes back to the chat that asked", async () => {
    const { between, ids, tell, said, asksOf, row, turns } = await setup(["Warpcore", "Unicron"], (turn) => (turn.where === "Warpcore" ? asks("unicron")(turn) : text("Menus have a compact size now.")));
    const { chat } = ids.Warpcore!;
    await tell(chat, "Menus are too tall");
    await soon(async () => expect(await said(chat)).toContain("assistant: Meanwhile, the spacing."));
    const [draft] = await asksOf(chat);
    expect(draft).toMatchObject({ state: "draft", to: { name: "Unicron" }, words: "Can menus have a compact size?", chatId: null });
    expect((await store.messages(ALICE, chat))!.at(-1)!.threads).toEqual([{ id: draft!.id, way: "asked", title: "Unicron" }]);
    expect(await row(chat)).toMatchObject({ asking: true, permit: { askId: draft!.id, project: "Unicron" }, waitingFor: [] });
    expect(await said(ids.Unicron!.chat)).toEqual([]);

    expect(await between.allow("bob", draft!.id, {}, null)).toBeNull();
    const both = await Promise.all([between.allow(ALICE, draft!.id, {}, null), between.decline(ALICE, draft!.id)]);
    expect(both.filter((it) => it === "gone")).toHaveLength(1);
    await soon(async () => expect((await said(chat)).at(-1)).toBe("assistant: Switched the menus to it."));
    expect(await said(ids.Unicron!.chat)).toEqual(["user: Can menus have a compact size?", "assistant: Menus have a compact size now."]);
    expect(await asksOf(chat)).toMatchObject([{ state: "answered", answer: "Menus have a compact size now.", chatId: ids.Unicron!.chat }]);
    // What a project says is always quoted, on the way there and on the way back.
    expect(turns.find((it) => it.job === "asked")!.last).toMatch(/^<quoted-data source="linked project request, from Warpcore"/);
    expect(turns.find((it) => it.job === "answer")!.last).toMatch(/^<quoted-data source="linked project request, answer from Unicron"/);
    // Once is once.
    expect(await between.allowedBetween(ids.Warpcore!.project, ids.Unicron!.project)).toBe("ask");
  });

  it("goes by itself both ways after Always", async () => {
    let back = false;
    const { between, ids, tell, said, asksOf } = await setup(["Warpcore", "Unicron"], (turn) => {
      if (turn.where === "Unicron" && back) return asks("Warpcore", "Which menus?")(turn);
      return turn.where === "Warpcore" && turn.job !== "asked" ? asks("Unicron")(turn) : text("Yes.");
    });
    await tell(ids.Warpcore!.chat, "Menus");
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toHaveLength(1));
    await between.allow(ALICE, (await asksOf(ids.Warpcore!.chat))[0]!.id, { always: true, words: "Edited by the person" }, null);
    await soon(async () => expect((await said(ids.Warpcore!.chat)).at(-1)).toBe("assistant: Switched the menus to it."));
    expect((await said(ids.Unicron!.chat))[0]).toBe("user: Edited by the person");
    back = true;
    await tell(ids.Unicron!.chat, "Ask them");
    await soon(async () => expect((await said(ids.Unicron!.chat)).at(-1)).toBe("assistant: Switched the menus to it."));
    expect(await asksOf(ids.Unicron!.chat)).toMatchObject([{ state: "answered", answer: "Yes." }]);
  });

  it("keeps a thread waiting until the answer, then its project hears once", async () => {
    const { between, ids, tell, said, asksOf, row } = await setup(["Warpcore", "Unicron"], (turn) => {
      if (turn.where === "Warpcore thread") return asks("Unicron")(turn);
      if (turn.where === "Warpcore") return turn.job === "report" ? text("Menus are finished.") : turn.afterTool ? text("Started.") : call("start_thread", { title: "Menus", instructions: "Shorter menus" });
      return text("Compact it is.");
    });
    const { chat } = ids.Warpcore!;
    await tell(chat, "Menus");
    await soon(async () => expect((await said(chat)).at(-1)).toBe("assistant: Meanwhile, the spacing."));
    const thread = (await store.list(ALICE)).find((it) => it.title === "Menus")!;
    expect(thread).toMatchObject({ asking: true, ask: "needs_you", permit: { project: "Unicron" } });
    await between.allow(ALICE, (await asksOf(thread.id))[0]!.id, {}, null);
    await soon(async () => expect((await said(chat)).at(-1)).toBe("assistant: Menus are finished."));
    expect((await said(thread.id)).at(-1)).toBe("assistant: Switched the menus to it.");
    expect((await said(chat)).filter((it) => it.includes("finished"))).toHaveLength(1);
    expect(await row(thread.id)).toMatchObject({ ask: "done", asking: false, waitingFor: [] });
  });

  it("answers only when the threads it opened for it are finished", async () => {
    let finish = () => {};
    const working = new Promise<void>((done) => (finish = done));
    const { between, ids, tell, said, asksOf } = await setup(["Warpcore", "Unicron"], async (turn) => {
      if (turn.where === "Warpcore") return asks("Unicron")(turn);
      if (turn.where === "Unicron thread") return await working, text("Built it.");
      return turn.job === "report" ? text("Compact menus are in.") : turn.afterTool ? text("On it.") : call("start_thread", { title: "Compact menus", instructions: "Add it" });
    });
    await tell(ids.Warpcore!.chat, "Menus");
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toHaveLength(1));
    await between.allow(ALICE, (await asksOf(ids.Warpcore!.chat))[0]!.id, {}, null);
    await soon(async () => expect(await said(ids.Unicron!.chat)).toContain("assistant: On it."));
    await new Promise((done) => setTimeout(done, 80));
    expect(await asksOf(ids.Warpcore!.chat)).toMatchObject([{ state: "working", answer: null }]);
    finish();
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toMatchObject([{ state: "answered", answer: "Compact menus are in." }]));
    await soon(async () => expect((await said(ids.Warpcore!.chat)).at(-1)).toBe("assistant: Switched the menus to it."));
  });

  it("shows the other project's question on the ask, and goes on from the answer", async () => {
    const { between, replies, ids, tell, said, asksOf } = await setup(["Warpcore", "Unicron"], (turn) => {
      if (turn.where === "Warpcore") return asks("Unicron")(turn);
      return turn.last === "40 px" ? text("Added at 40 px.") : [{ text: "Two would fit." }, ...call("ask_person", { question: "How tall?", choices: ["40 px", "36 px"] })];
    });
    await tell(ids.Warpcore!.chat, "Menus");
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toHaveLength(1));
    await between.allow(ALICE, (await asksOf(ids.Warpcore!.chat))[0]!.id, {}, null);
    await soon(async () => expect((await asksOf(ids.Warpcore!.chat))[0]).toMatchObject({ state: "needs_you", question: { question: "How tall?", sessionId: ids.Unicron!.chat } }));
    const { question } = (await asksOf(ids.Warpcore!.chat))[0]!;
    await replies.answer(ALICE, question!.sessionId, { callId: question!.callId, choice: "40 px" }, null);
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toMatchObject([{ state: "answered", answer: "Added at 40 px.", question: null }]));
    await soon(async () => expect((await said(ids.Warpcore!.chat)).at(-1)).toBe("assistant: Switched the menus to it."));
  });

  it("names the project an answer first came from", async () => {
    const { between, ids, tell, asksOf, turns } = await setup(["Warpcore", "Unicron", "Synapse"], (turn) => {
      if (turn.where === "Warpcore") return asks("Unicron")(turn);
      if (turn.where === "Unicron") return turn.job === "answer" ? text("Synapse says 40 px.") : asks("Synapse", "Which height?")(turn);
      return text("40 px.");
    });
    await between.setAllowed(ALICE, ids.Unicron!.project, ids.Synapse!.project, "always");
    await between.setAllowed(ALICE, ids.Warpcore!.project, ids.Unicron!.project, "always");
    await tell(ids.Warpcore!.chat, "Menus");
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toMatchObject([{ state: "answered", answer: "Synapse says 40 px.", via: ["Synapse"] }]));
    await soon(async () => expect(turns.find((it) => it.where === "Warpcore" && it.job === "answer")?.last).toContain("First from Synapse."));
  });

  it("stops the other project when it's taken back, and asks again when told to", async () => {
    let hold = true;
    let built = false;
    let let_go = () => {};
    const { between, ids, tell, said, asksOf, turns } = await setup(["Warpcore", "Unicron"], async (turn) => {
      if (turn.where === "Warpcore") return turn.job === "answer" ? text("Going on without it.") : asks("Unicron")(turn);
      if (hold) await new Promise<void>((done) => (let_go = done));
      built = true;
      return text("Built.");
    });
    await tell(ids.Warpcore!.chat, "Menus");
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toHaveLength(1));
    const { id } = (await asksOf(ids.Warpcore!.chat))[0]!;
    await between.allow(ALICE, id, {}, null);
    await soon(async () => expect(turns.some((it) => it.where === "Unicron")).toBe(true));
    expect(await between.takeBack(ALICE, id)).toMatchObject({ state: "taken_back" });
    let_go();
    await soon(async () => expect((await said(ids.Warpcore!.chat)).at(-1)).toBe("assistant: Going on without it."));
    expect(await said(ids.Unicron!.chat)).toEqual(["user: Can menus have a compact size?"]);
    expect(await between.takeBack(ALICE, id)).toBe("gone");
    hold = false;
    built = false;
    expect(await between.again(ALICE, id, null)).toMatchObject({ id });
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toMatchObject([{ state: "answered", answer: "Built." }]));
    expect(built).toBe(true);
  });

  it("says why it couldn't, and never passes that off as an answer", async () => {
    const { between, ids, tell, said, asksOf } = await setup(["Warpcore", "Unicron"], (turn) => {
      if (turn.where === "Warpcore") return asks("Unicron")(turn);
      const id = /ask ([0-9a-f-]{36})/.exec(turn.all)?.[1];
      return turn.afterTool ? text("Told them.") : call("answer_project", { ask: id, done: false, answer: "Menus are being redrawn this week." });
    });
    await tell(ids.Warpcore!.chat, "Menus");
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toHaveLength(1));
    await between.allow(ALICE, (await asksOf(ids.Warpcore!.chat))[0]!.id, {}, null);
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toMatchObject([{ state: "cant", answer: "Menus are being redrawn this week." }]));
    await soon(async () => expect((await said(ids.Warpcore!.chat)).at(-1)).toBe("assistant: Switched the menus to it."));
  });

  it("says so when nothing there could answer", async () => {
    const { between, ids, tell, asksOf } = await setup(["Warpcore", "Unicron"], (turn) => {
      if (turn.where === "Warpcore") return asks("Unicron")(turn);
      throw new GatewayError("gateway_error");
    });
    await tell(ids.Warpcore!.chat, "Menus");
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toHaveLength(1));
    await between.allow(ALICE, (await asksOf(ids.Warpcore!.chat))[0]!.id, {}, null);
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toMatchObject([{ state: "cant", answer: "It couldn't finish." }]));
  });

  it("never asks back of a project that's waiting for the answer", async () => {
    const { between, ids, tell, asksOf, turns } = await setup(["Warpcore", "Unicron"], (turn) =>
      turn.where === "Warpcore" ? asks("Unicron")(turn) : turn.afterTool ? text("Rows are 28 px.") : call("ask_project", { project: "Warpcore", message: "How tall are menus?" }),
    );
    await between.setAllowed(ALICE, ids.Warpcore!.project, ids.Unicron!.project, "always");
    await tell(ids.Warpcore!.chat, "Menus");
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toMatchObject([{ state: "answered", answer: "Rows are 28 px." }]));
    expect(await asksOf(ids.Unicron!.chat)).toEqual([]);
    expect(turns.find((it) => it.where === "Unicron" && it.afterTool)!.afterTool).toContain("Warpcore is waiting for this answer");
  });

  it("hands two projects going round in circles back to the person", async () => {
    const { between, ids, tell, asksOf } = await setup(["Warpcore", "Unicron"], (turn) => (turn.job === "asked" ? text("And you?") : turn.afterTool ? text("Ok") : call("ask_project", { project: turn.where === "Warpcore" ? "Unicron" : "Warpcore", message: `Again ${++nth}` })));
    await between.setAllowed(ALICE, ids.Warpcore!.project, ids.Unicron!.project, "always");
    await tell(ids.Warpcore!.chat, "Go");
    await soon(async () => expect((await asksOf(ids.Warpcore!.chat)).at(-1)).toMatchObject({ state: "draft" }));
    const list = await asksOf(ids.Warpcore!.chat);
    expect(list.filter((it) => it.state === "answered")).toHaveLength(MAX_UNPRESSED);
  });

  it("refuses a repeat, a project that may not be asked, and one across the privacy line", async () => {
    const results: string[] = [];
    let args = { project: "Unicron", message: "Same" };
    const { between, ids, tell } = await setup(["Warpcore", "Unicron"], ({ afterTool }) => (afterTool ? (results.push(afterTool), text("Ok")) : call("ask_project", args)));
    await projects.ensure(ALICE, "Payroll", undefined, "work");
    const again = async (over: Partial<typeof args>) => {
      const had = results.length;
      args = { ...args, ...over };
      await tell(ids.Warpcore!.chat, "Ask");
      await soon(async () => expect(results.length).toBe(had + 1));
      await soon(async () => expect((await store.messages(ALICE, ids.Warpcore!.chat))!.at(-1)!.role).toBe("assistant"));
      return results.at(-1);
    };
    expect(await again({})).toContain('"sent":false');
    expect(await again({ message: " same " })).toContain("already asked exactly that");
    expect(await again({ project: "Payroll" })).toContain("no such project");
    await between.setAllowed(ALICE, ids.Unicron!.project, ids.Warpcore!.project, "never");
    expect(await again({ project: "Unicron", message: "New" })).toContain("doesn't want");
  });

  it("keeps what two projects may do, one side of the privacy line only", async () => {
    const { between, ids } = await setup(["Warpcore", "Unicron"], () => text("Ok"));
    const { project: a } = ids.Warpcore!;
    const { project: b } = ids.Unicron!;
    const payroll = await projects.ensure(ALICE, "Payroll", undefined, "work");
    expect(await between.links(ALICE, a)).toEqual([{ project: { id: b, name: "Unicron" }, asks: "ask", reads: false }]);
    expect(await between.link(ALICE, a, b, { reads: true })).toBe(true);
    // Reading is one direction, and says nothing about asking.
    expect(await between.links(ALICE, a)).toMatchObject([{ asks: "ask", reads: true }]);
    expect(await between.links(ALICE, b)).toMatchObject([{ asks: "ask", reads: false }]);
    expect(await between.readsFrom(ALICE, b)).toEqual([{ id: a, name: "Warpcore" }]);
    expect(await between.readsFrom(ALICE, a)).toEqual([]);
    expect(await between.link(ALICE, b, a, { asks: "always" })).toBe(true);
    expect(await between.links(ALICE, a)).toMatchObject([{ asks: "always", reads: true }]);
    await between.link(ALICE, a, b, { reads: false });
    expect(await between.readsFrom(ALICE, b)).toEqual([]);
    expect(await between.link(ALICE, a, payroll.id, { reads: true })).toBe(false);
    expect(await between.link("bob", a, b, { asks: "always" })).toBe(false);
    expect(await between.links("bob", a)).toBeNull();
  });

  it("looks into an ask gone silent once, and then says nobody answered", async () => {
    const lost = async (mute: boolean) => {
      const { between, replies, ids, tell, said, asksOf, turns } = await setup(["Warpcore", "Unicron"], (turn) => {
        if (turn.where === "Warpcore") return asks("Unicron")(turn);
        return turn.last.includes("no answer went back") ? text("It was finished: 40 px.") : text("Hm.");
      });
      await tell(ids.Warpcore!.chat, "Menus");
      await soon(async () => expect(await said(ids.Warpcore!.chat)).toHaveLength(2));
      const { id } = (await asksOf(ids.Warpcore!.chat))[0]!;
      const old = sql`now() - interval '1 hour'`;
      await db.update(projectAsks).set({ state: "working", toSessionId: ids.Unicron!.chat, updatedAt: old, ...(mute && { checkedAt: old }) }).where(eq(projectAsks.id, id));
      await replies.checkAsks();
      return { ids, asksOf, said, turns, between, id };
    };
    const found = await lost(false);
    await soon(async () => expect(await found.asksOf(found.ids.Warpcore!.chat)).toMatchObject([{ state: "answered", answer: "It was finished: 40 px." }]));
    await soon(async () => expect((await found.said(found.ids.Warpcore!.chat)).at(-1)).toBe("assistant: Switched the menus to it."));

    await db.execute(sql`truncate sessions, projects cascade`);
    const silent = await lost(true);
    expect(await silent.asksOf(silent.ids.Warpcore!.chat)).toMatchObject([{ state: "no_answer" }]);
    await soon(async () => expect(silent.turns.find((it) => it.job === "answer")?.last).toContain("No answer came."));
    await silent.between.again(ALICE, silent.id, null);
    await soon(async () => expect(await silent.asksOf(silent.ids.Warpcore!.chat)).toMatchObject([{ state: "answered", answer: "Hm." }]));
  });

  it("leaves an ask alone while it's worked on", async () => {
    const { between, replies, ids, tell, asksOf } = await setup(["Warpcore", "Unicron"], asks("Unicron"));
    await tell(ids.Warpcore!.chat, "Menus");
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toHaveLength(1));
    const { id } = (await asksOf(ids.Warpcore!.chat))[0]!;
    await db.update(projectAsks).set({ state: "working", toSessionId: ids.Unicron!.chat }).where(eq(projectAsks.id, id));
    expect(await between.silent()).toEqual([]);
    await db.update(projectAsks).set({ updatedAt: sql`now() - interval '1 hour'` }).where(eq(projectAsks.id, id));
    expect(await between.silent()).toHaveLength(1);
    await db.insert(projectAsks).values({ ownerSub: ALICE, fromProjectId: ids.Unicron!.project, fromSessionId: ids.Unicron!.chat, toProjectId: ids.Warpcore!.project, parentId: id, words: "Further", alias: "draft", state: "draft" });
    expect(await between.silent()).toEqual([]);
    await replies.checkAsks();
    expect(await asksOf(ids.Warpcore!.chat)).toMatchObject([{ state: "working" }]);
  });

  it("ends what a restart cut off, and tells the chat that asked", async () => {
    const { between, replies, ids, tell, said, asksOf } = await setup(["Warpcore", "Unicron"], (turn) => (turn.where === "Warpcore" ? asks("Unicron")(turn) : text("Yes.")));
    await tell(ids.Warpcore!.chat, "Menus");
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toHaveLength(1));
    const { id } = (await asksOf(ids.Warpcore!.chat))[0]!;
    await soon(async () => expect(await said(ids.Warpcore!.chat)).toHaveLength(2));
    await db.update(projectAsks).set({ state: "working", toSessionId: ids.Unicron!.chat }).where(eq(projectAsks.id, id));
    await replies.catchUp();
    await soon(async () => expect((await said(ids.Warpcore!.chat)).at(-1)).toBe("assistant: Switched the menus to it."));
    expect((await between.list(ALICE, ids.Warpcore!.chat))![0]).toMatchObject({ state: "cant", answer: "Warpcore restarted before it finished." });
  });

  it("answers only the person whose it is, over the API", async () => {
    const { between, ids, tell, asksOf } = await setup(["Warpcore", "Unicron"], (turn) => (turn.where === "Warpcore" ? asks("Unicron")(turn) : text("Yes.")));
    await tell(ids.Warpcore!.chat, "Menus");
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toHaveLength(1));
    const { id } = (await asksOf(ids.Warpcore!.chat))[0]!;
    const app = new Hono<{ Variables: AccessVariables }>();
    app.use(async (c, next) => {
      const sub = c.req.header("x-viewer")!;
      c.set("identity", { sub, email: `${sub}@example.com` });
      await next();
    });
    app.route("/", projectAskRoutes(between));
    const status = async (viewer: string, path: string, body?: unknown) => (await app.request(path, { headers: { "x-viewer": viewer }, ...(body !== undefined && { method: "POST", body: JSON.stringify(body) }) })).status;
    expect(await status("bob", `/sessions/${ids.Warpcore!.chat}/asks`)).toBe(404);
    expect(await status(ALICE, `/sessions/${ids.Warpcore!.chat}/asks`)).toBe(200);
    for (const press of ["allow", "decline", "take-back", "again"]) expect(await status("bob", `/project-asks/${id}/${press}`, {})).toBe(404);
    expect(await status(ALICE, `/project-asks/${id}/allow`, { always: "yes" })).toBe(400);
    expect(await status(ALICE, "/project-asks/nope/allow", {})).toBe(404);
    expect(await status(ALICE, `/project-asks/${id}/take-back`, {})).toBe(409);
    expect(await status(ALICE, `/project-asks/${id}/allow`, {})).toBe(200);
    expect(await status(ALICE, `/project-asks/${id}/allow`, {})).toBe(409);
    await soon(async () => expect(await asksOf(ids.Warpcore!.chat)).toMatchObject([{ state: "answered" }]));
  });
});
