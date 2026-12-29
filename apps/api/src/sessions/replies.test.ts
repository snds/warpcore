import { limitedBy } from "@warpcore/contracts";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { STARTERS } from "@warpcore/contracts/starters";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Message, Reply, ReplyEvent, Session, Spend } from "@warpcore/contracts";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import type { Db } from "../db/client";
import { projects, replyDrafts } from "../db/schema";
import { GatewayError, type ChatMessage, type Gateway, type GatewayChunk } from "../gateway";
import { askFormTool } from "./ask-form-tool";
import { checklistTool } from "./checklist-tool";
import { CONTINUE_RULE, contextFor, createReplies, projectInstructionsText, RULES, type ChatTool } from "./replies";
import { createSessionStore } from "./store";

const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const store = createSessionStore(db);

const ALICE = "alice";
const BOB = "bob";
const SPEND: Spend = { todayUsd: 1, capUsd: 10, warning: false, state: "ok", aliases: [] };
const info = (alias: string) => ({ alias, description: alias, model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5" });

/** A gateway the test feeds by hand, so a reply can be held open partway through. */
function fakeGateway(route: { model: string; routing: "primary" | "fallback" } = { model: "ollama_chat/qwen3.6:35b", routing: "primary" }) {
  const queue: (GatewayChunk | Error | "end")[] = [];
  let wake = () => {};
  let refuseTools = false;
  const received: ChatMessage[][] = [];
  const offered: (string[] | undefined)[] = [];
  const gateway: Gateway = {
    aliases: () => [info("draft"), info("frontier")],
    spend: async () => SPEND,
    stream: async (_alias, messages, signal, options) => {
      // Warpcore's own small asks (a conversation's name, T1.3; a summary, T1.7) answer at once and leave the queue,
      // which feeds the replies under test, alone.
      const own = messages[0]?.role === "system" && /^(Name this conversation|Summarise this stretch|Suggest up to 3)/.test(messages[0].content);
      if (own) return { ...route, chunks: (async function* () { yield { text: "A name" }; })() };
      received.push(messages);
      offered.push(options?.tools?.map((t) => t.name));
      if (refuseTools && options?.tools?.length) throw new GatewayError("gateway_error");
      return {
        ...route,
        chunks: (async function* () {
          for (;;) {
            if (signal.aborted) throw new DOMException("Aborted", "AbortError");
            const next = queue.shift();
            if (next === "end") return;
            if (next instanceof Error) throw next;
            if (next) yield next;
            else
              await new Promise<void>((r) => {
                wake = r;
                signal.addEventListener("abort", () => r(), { once: true });
              });
          }
        })(),
      };
    },
  };
  return {
    gateway,
    received,
    offered,
    /** As a model that can't take tools: any request that offers them fails. */
    refuseTools: () => {
      refuseTools = true;
    },
    feed: (...items: (GatewayChunk | Error | "end")[]) => {
      queue.push(...items);
      wake();
    },
  };
}

function setup(gateway: Gateway | null) {
  const app = createApp({ verify: async (sub) => ({ email: `${sub}@example.com`, sub }) }, store, gateway);
  const call = async (viewer: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    app.request(`/api${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", [ACCESS_HEADER]: viewer, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const newSession = async (viewer = ALICE) => {
    const session = Session.parse(((await (await call(viewer, "/sessions", {})).json()) as { session: unknown }).session);
    await call(viewer, `/sessions/${session.id}/messages`, { content: "hello" });
    return session;
  };
  const startReply = async (sessionId: string, viewer = ALICE, alias = "draft") => {
    const response = await call(viewer, `/sessions/${sessionId}/replies`, { alias });
    expect(response.status).toBe(202);
    return Reply.parse(((await response.json()) as { reply: unknown }).reply);
  };
  const remove = (viewer: string, sessionId: string) => app.request(`/api/sessions/${sessionId}`, { method: "DELETE", headers: { [ACCESS_HEADER]: viewer } });
  const takeBack = (viewer: string, sessionId: string) => app.request(`/api/sessions/${sessionId}/turns/last`, { method: "DELETE", headers: { [ACCESS_HEADER]: viewer } });
  const del = (viewer: string, path: string) => app.request(`/api${path}`, { method: "DELETE", headers: { [ACCESS_HEADER]: viewer } });
  return { call, del, newSession, startReply, remove, takeBack };
}

type Frame = { id: number; event: ReplyEvent };

/** Reads SSE frames until `count` have arrived or the stream ends, then hangs up, as a dropped phone does. */
async function read(response: Response, count = Infinity): Promise<Frame[]> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  const frames: Frame[] = [];
  let buffer = "";
  while (frames.length < count) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop()!;
    for (const part of parts) {
      const id = /^id: ?(\d+)$/m.exec(part)?.[1];
      const data = /^data: ?(.*)$/m.exec(part)?.[1];
      if (!id || !data) continue;
      const event = ReplyEvent.parse(JSON.parse(data));
      // Named waits (phase) come between the others; these tests are about what they say, so they skip them.
      if (event.type !== "phase") frames.push({ id: Number(id), event });
    }
  }
  await reader.cancel();
  return frames;
}

const text = (frames: Frame[]) => frames.flatMap((f) => (f.event.type === "token" ? [f.event.text] : [])).join("");
const COMPLETE: (GatewayChunk | "end")[] = [{ text: "hi " }, { text: "there" }, { usage: { inputTokens: 5, outputTokens: 2, costUsd: 0.0123456 } }, "end"];

beforeAll(async () => {
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
}, 60_000);

beforeEach(async () => {
  await db.execute(sql`truncate sessions cascade`);
});

afterAll(() => client.close());

describe("a reply", () => {
  it("streams routing, text, cost and done, in order, and stores the message", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    fake.feed(...COMPLETE);

    const response = await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(response.headers.get("cache-control")).toContain("no-transform");
    const frames = await read(response);

    expect(frames.map((f) => f.event.type)).toEqual(["routing", "token", "token", "cost", "done"]);
    // Ids 1 and 2 are the named waits: starting, then waiting for the model.
    expect(frames.map((f) => f.id)).toEqual([3, 4, 5, 6, 7]);
    expect(frames[0]!.event).toEqual({ type: "routing", alias: "draft", model: "ollama_chat/qwen3.6:35b", routing: "primary" });
    expect(frames[3]!.event).toEqual({ type: "cost", inputTokens: 5, outputTokens: 2, costUsd: "0.012346", spend: SPEND });

    const stored = (((await (await call(ALICE, `/sessions/${session.id}/messages?after=1`)).json()) as { messages: unknown[] }).messages).map((m) => Message.parse(m));
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      role: "assistant",
      content: "hi there",
      status: "complete",
      alias: "draft",
      model: "ollama_chat/qwen3.6:35b",
      routing: "primary",
      inputTokens: 5,
      outputTokens: 2,
      costUsd: "0.012346",
    });
  });

  it("records the fallback, and no cost as zero for a model that reports none", async () => {
    const fake = fakeGateway({ model: "anthropic/claude-haiku-5-5", routing: "fallback" });
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    fake.feed({ text: "ok" }, { usage: { inputTokens: 1, outputTokens: 1, costUsd: null } }, "end");
    const frames = await read(await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`));
    expect(frames.at(-1)!.event).toMatchObject({ type: "done", message: { routing: "fallback", model: "anthropic/claude-haiku-5-5", costUsd: "0.000000" } });
  });

  it("gives the model the conversation, without partial replies", async () => {
    const fake = fakeGateway();
    const { newSession, startReply, call } = setup(fake.gateway);
    const session = await newSession();
    await store.append(ALICE, session.id, { role: "assistant", content: "half a thou", status: "interrupted" });
    await call(ALICE, `/sessions/${session.id}/messages`, { content: "again" });
    await startReply(session.id);
    await expect.poll(() => fake.received.length).toBe(1);
    expect(fake.received[0]).toEqual([
      RULES,
      { role: "user", content: "hello" },
      { role: "user", content: "again" },
    ]);
    fake.feed("end");
  });

  it("helps a chat a chip began, and names it only once the person has said something of their own", async () => {
    const fake = fakeGateway();
    const { call, startReply } = setup(fake.gateway);
    const session = Session.parse(((await (await call(ALICE, "/sessions", {})).json()) as { session: unknown }).session);
    const title = async () => ((await (await call(ALICE, `/sessions/${session.id}`)).json()) as { session: Session }).session.title;
    await call(ALICE, `/sessions/${session.id}/messages`, { content: STARTERS.doc });
    await startReply(session.id);
    await expect.poll(() => fake.received.length).toBe(1);
    expect(fake.received[0]!.map((m) => m.role)).toEqual(["system", "system", "user"]);
    expect(fake.received[0]![1]!.content).toContain("write a doc");
    fake.feed({ text: "What's it about?" });
    fake.feed("end");
    await expect.poll(async () => ((await (await call(ALICE, `/sessions/${session.id}/messages`)).json()) as { messages: unknown[] }).messages.length).toBe(2);
    await new Promise((r) => setTimeout(r, 100));
    expect(await title()).toBeNull();
    await call(ALICE, `/sessions/${session.id}/messages`, { content: "Moving house" });
    await startReply(session.id);
    await expect.poll(() => fake.received.length).toBe(2);
    // The help lasts for the whole chat.
    expect(fake.received[1]![1]!.content).toContain("write a doc");
    fake.feed({ text: "# Moving house" });
    fake.feed("end");
    await expect.poll(title).toBe("A name");
  });

  it("gives a project's chats its instructions, right after Chat's rules (Project Settings)", async () => {
    const fake = fakeGateway();
    const { call, startReply } = setup(fake.gateway);
    const session = Session.parse(((await (await call(ALICE, "/sessions", { projectTag: "Harbour" })).json()) as { session: unknown }).session);
    await db.update(projects).set({ instructions: "Answer in one line." }).where(eq(projects.id, session.projectId!));
    await call(ALICE, `/sessions/${session.id}/messages`, { content: "hello" });
    await startReply(session.id);
    await expect.poll(() => fake.received.length).toBe(1);
    expect(fake.received[0]).toEqual([RULES, { role: "system", content: projectInstructionsText("Answer in one line.") }, { role: "user", content: "hello" }]);
    fake.feed("end");
  });
});

describe("the AG-UI view (landscape pick 5)", () => {
  it("streams the same reply as AG-UI events, and refuses another format", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    fake.feed(...COMPLETE);
    expect((await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events?format=xml`)).status).toBe(400);
    const body = await (await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events?format=ag-ui`)).text();
    const types = [...body.matchAll(/^data: ?(.*)$/gm)].map((m) => (JSON.parse(m[1]!) as { type: string }).type);
    expect(types[0]).toBe("RUN_STARTED");
    expect(types.filter((t) => t === "TEXT_MESSAGE_CONTENT")).toHaveLength(2);
    expect(types.at(-1)).toBe("RUN_FINISHED");
  });
});

describe("a restart (landscape pick 6)", () => {
  it("keeps a streaming reply's words, which recovery turns into an interrupted message", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    await startReply(session.id);
    fake.feed({ text: "half of " }, { text: "an answer" });
    // The first words are written at once; the API "dies" here, with the reply still open.
    await vi.waitFor(async () => expect((await db.select().from(replyDrafts))[0]?.content).toBe("half of "), { timeout: 2_000 });

    expect(await store.recoverDrafts()).toBe(1);
    expect(await db.select().from(replyDrafts)).toEqual([]);
    const stored = (((await (await call(ALICE, `/sessions/${session.id}/messages?after=1`)).json()) as { messages: unknown[] }).messages).map((m) => Message.parse(m));
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ role: "assistant", content: "half of ", status: "interrupted", alias: "draft", model: "ollama_chat/qwen3.6:35b" });
    fake.feed("end");
  });

  it("leaves no draft once a reply is a message, so nothing is recovered twice", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    fake.feed(...COMPLETE);
    await read(await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`));
    await vi.waitFor(async () => expect(await db.select().from(replyDrafts)).toEqual([]), { timeout: 2_000 });
    expect(await store.recoverDrafts()).toBe(0);
  });

  it("drops a draft with no words, and one whose conversation is gone", async () => {
    const session = await store.create(ALICE, { partition: "personal" });
    await store.saveDraft({ replyId: crypto.randomUUID(), sessionId: session.id, ownerSub: ALICE, alias: "draft", model: null, routing: null, content: "   " });
    expect(await store.recoverDrafts()).toBe(0);
    expect(await db.select().from(replyDrafts)).toEqual([]);
  });
});

describe("the queue (pi-desktop)", () => {
  it("holds a message sent while a reply runs, then sends it when the reply ends well", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    const queued = await call(ALICE, `/sessions/${session.id}/queue`, { content: "and then?", alias: "draft" });
    expect(queued.status).toBe(201);
    expect(((await queued.json()) as { queue: unknown[]; next: unknown }).next).toBeNull();
    fake.feed(...COMPLETE);
    const frames = await read(await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`));
    const handed = frames.find((f) => f.event.type === "queue")!.event as Extract<ReplyEvent, { type: "queue" }>;
    expect(handed.items).toEqual([]);
    expect(handed.next!.message).toMatchObject({ role: "user", content: "and then?" });
    await expect.poll(() => fake.received.length).toBe(2);
    expect(fake.received[1]!.at(-1)).toEqual({ role: "user", content: "and then?" });
    fake.feed({ text: "then this" }, "end");
    await expect.poll(async () => (await store.messages(ALICE, session.id))!.map((m) => m.content)).toEqual(["hello", "hi there", "and then?", "then this"]);
  });

  it("keeps the queue when the reply is stopped, and Remove takes one out", async () => {
    const fake = fakeGateway();
    const { call, del, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    await call(ALICE, `/sessions/${session.id}/queue`, { content: "later", alias: "draft" });
    await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/cancel`, {});
    await expect.poll(() => call(ALICE, `/sessions/${session.id}/replies/active`).then((r) => r.json())).toEqual({ reply: null });
    const { queue } = (await (await call(ALICE, `/sessions/${session.id}/queue`)).json()) as { queue: { id: string }[] };
    expect(queue).toHaveLength(1);
    const removed = await del(ALICE, `/sessions/${session.id}/queue/${queue[0]!.id}`);
    expect(((await removed.json()) as { queue: unknown[] }).queue).toEqual([]);
    // Someone else's chat has no queue to see.
    expect((await call(BOB, `/sessions/${session.id}/queue`)).status).toBe(404);
  });

  it("sends at once when nothing is answering", async () => {
    const fake = fakeGateway();
    const { call } = setup(fake.gateway);
    const session = Session.parse(((await (await call(ALICE, "/sessions", {})).json()) as { session: unknown }).session);
    const body = (await (await call(ALICE, `/sessions/${session.id}/queue`, { content: "now", alias: "draft" })).json()) as { queue: unknown[]; next: { message: { content: string } } };
    expect(body.queue).toEqual([]);
    expect(body.next.message.content).toBe("now");
    fake.feed("end");
  });
});

describe("chat extras (pi-desktop)", () => {
  it("keeps a reply's quote as a link, and gives the model the quote ahead of the words", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const [hello] = (await store.messages(ALICE, session.id))!;
    const sent = await call(ALICE, `/sessions/${session.id}/messages`, { content: "why?", replyTo: { id: hello!.id, excerpt: "hello" } });
    expect(((await sent.json()) as { message: unknown }).message).toMatchObject({ content: "why?", replyTo: { id: hello!.id, excerpt: "hello" } });
    // A link to a message of another chat isn't kept; the words are.
    const other = await newSession();
    const stray = await call(ALICE, `/sessions/${other.id}/messages`, { content: "huh", replyTo: { id: hello!.id, excerpt: "hello" } });
    expect(((await stray.json()) as { message: unknown }).message).toMatchObject({ replyTo: { id: null, excerpt: "hello" } });
    await startReply(session.id);
    await expect.poll(() => fake.received.length).toBe(1);
    expect(fake.received[0]!.at(-1)).toEqual({ role: "user", content: "> hello\n\nwhy?" });
    fake.feed("end");
  });

  it("says how full the chat is, and what its last reply used", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    fake.feed(...COMPLETE);
    await read(await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`));
    const { context } = (await (await call(ALICE, `/sessions/${session.id}/context`)).json()) as { context: Record<string, unknown> };
    expect(context).toMatchObject({ summarised: false, summariseAt: 0.8, turns: 2, last: { inputTokens: 5, outputTokens: 2 } });
    expect(context.fill).toBeCloseTo(13 / 100_000, 3);
    expect((await call(BOB, `/sessions/${session.id}/context`)).status).toBe(404);
  });

  it("writes next steps after a reply and keeps them on it", async () => {
    const fake = fakeGateway();
    const original = fake.gateway.stream;
    fake.gateway.stream = async (alias, messages, signal, options) =>
      messages[0]?.role === "system" && messages[0].content.startsWith("Suggest up to 3")
        ? { model: "m", routing: "primary", chunks: (async function* () { yield { text: "Add tests\nShip it" }; })() }
        : original(alias, messages, signal, options);
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    fake.feed(...COMPLETE);
    const frames = await read(await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`));
    const done = frames.at(-1)!.event as Extract<ReplyEvent, { type: "done" }>;
    const steps = await call(ALICE, `/sessions/${session.id}/messages/${done.message!.id}/next-steps`);
    expect(await steps.json()).toEqual({ suggestions: ["Add tests", "Ship it"] });
    await expect.poll(async () => (await store.messages(ALICE, session.id))!.at(-1)!.suggestions).toEqual(["Add tests", "Ship it"]);
  });
});

describe("reconnecting", () => {
  it("loses nothing and repeats nothing, with Last-Event-ID", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    const url = `/sessions/${session.id}/replies/${reply.id}/events`;

    fake.feed({ text: "one " }, { text: "two " });
    const before = await read(await call(ALICE, url), 2); // routing and "one", then the phone drops

    // Text arrives while nobody is connected.
    fake.feed({ text: "three " });
    fake.feed({ text: "four" }, { usage: { inputTokens: 1, outputTokens: 4, costUsd: 0 } }, "end");
    await expect.poll(() => call(ALICE, `/sessions/${session.id}/replies/active`).then((r) => r.json())).toEqual({ reply: null });

    const after = await read(await call(ALICE, url, undefined, { "last-event-id": String(before.at(-1)!.id) }));
    expect(text([...before, ...after])).toBe("one two three four");
    expect([...before, ...after].map((f) => f.id)).toEqual([3, 4, 5, 6, 7, 8, 9]);
    expect(after.at(-1)!.event.type).toBe("done");
  });

  it("resumes with `after` too, for a stream reopened later", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    fake.feed(...COMPLETE);
    const frames = await read(await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events?after=5`));
    expect(frames.map((f) => f.id)).toEqual([6, 7]);
  });

  it("lets a second device follow from the start while it runs", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    expect(await (await call(ALICE, `/sessions/${session.id}/replies/active`)).json()).toEqual({ reply });
    const url = `/sessions/${session.id}/replies/${reply.id}/events`;
    const [phone, desktop] = await Promise.all([call(ALICE, url), call(ALICE, url)]);
    fake.feed(...COMPLETE);
    const [a, b] = await Promise.all([read(phone), read(desktop)]);
    expect(a).toEqual(b);
    expect(text(a)).toBe("hi there");
  });
});

describe("failure", () => {
  it("keeps the text so far when a stream is cut off, and allows a retry", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    fake.feed({ text: "half" }, new GatewayError("gateway_error"));
    const frames = await read(await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`));
    expect(frames.at(-1)!.event).toMatchObject({ type: "error", code: "gateway_error", partial: { content: "half", status: "interrupted" } });
    // The partial reply doesn't count as an answer, and isn't given to the model.
    await startReply(session.id);
    await expect.poll(() => fake.received.length).toBe(2);
    expect(fake.received[1]).toEqual([RULES, { role: "user", content: "hello" }]);
    fake.feed("end");
  });

  it("continues a cut-off reply from its own words, and keeps all of them in one message", async () => {
    const fake = fakeGateway();
    const { call, newSession } = setup(fake.gateway);
    const session = await newSession();
    await store.append(ALICE, session.id, { role: "assistant", content: "half a", status: "interrupted" });
    const response = await call(ALICE, `/sessions/${session.id}/replies`, { alias: "draft", resume: true });
    expect(response.status).toBe(202);
    const reply = Reply.parse(((await response.json()) as { reply: unknown }).reply);
    await expect.poll(() => fake.received.length).toBe(1);
    expect(fake.received[0]).toEqual([RULES, { role: "user", content: "hello" }, { role: "assistant", content: "half a" }, { role: "system", content: CONTINUE_RULE }]);
    fake.feed({ text: " thought" }, "end");
    const frames = await read(await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`));
    expect(text(frames)).toBe("half a thought");
    expect(frames.at(-1)!.event).toMatchObject({ type: "done", message: { content: "half a thought", status: "complete" } });
  });

  it("names its quiet stretches: starting, waiting for the model, and the step after a tool", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    fake.feed(...COMPLETE);
    const response = await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`);
    const body = await response.text();
    const phases = [...body.matchAll(/"phase":"(\w+)"/g)].map((m) => m[1]);
    expect(phases).toEqual(["starting", "model"]);
  });

  it("lists the aliases there are", async () => {
    const fake = fakeGateway();
    const { call } = setup(fake.gateway);
    expect(await (await call(ALICE, "/aliases")).json()).toEqual({ aliases: [info("draft"), info("frontier")] });
    expect(await (await setup(null).call(ALICE, "/aliases")).json()).toEqual({ aliases: [] });
  });

  it("says when the budget is spent, with nothing stored and nothing leaked", async () => {
    const gateway: Gateway = {
      aliases: () => [info("draft")],
      spend: async () => null,
      stream: async () => {
        throw new GatewayError("budget_exceeded");
      },
    };
    const { call, newSession, startReply } = setup(gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    const frames = await read(await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`));
    expect(frames).toHaveLength(1);
    expect(frames[0]!.event).toMatchObject({ type: "error", code: "budget_exceeded", partial: null });
    const stored = (await (await call(ALICE, `/sessions/${session.id}/messages?after=1`)).json()) as { messages: unknown[] };
    expect(stored.messages).toEqual([]);
  });

  it("says it's paused when a capped alias fails without saying why", async () => {
    const gateway: Gateway = {
      aliases: () => [info("draft")],
      spend: async () => ({ ...SPEND, aliases: [{ alias: "draft", todayUsd: 5, capUsd: 5, state: "paused" }] }),
      stream: async () => {
        throw new GatewayError("gateway_error");
      },
    };
    const { call, newSession, startReply } = setup(gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    const frames = await read(await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`));
    expect(frames[0]!.event).toMatchObject({ type: "error", code: "budget_exceeded", message: expect.stringMatching(/^Paused/) });
  });

  it("doesn't blame the cap for a failure on an alias with room left", async () => {
    const gateway: Gateway = {
      aliases: () => [info("draft")],
      spend: async () => ({ ...SPEND, aliases: [{ alias: "frontier", todayUsd: 5, capUsd: 5, state: "paused" }] }),
      stream: async () => {
        throw new GatewayError("gateway_error");
      },
    };
    const { call, newSession, startReply } = setup(gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    const frames = await read(await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`));
    expect(frames[0]!.event).toMatchObject({ type: "error", code: "gateway_error" });
  });

  it("doesn't pass on what an unexpected error says", async () => {
    const gateway: Gateway = {
      aliases: () => [info("draft")],
      spend: async () => null,
      stream: async () => {
        throw new Error("failed on: my private message");
      },
    };
    const { call, newSession, startReply } = setup(gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    const body = await (await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`)).text();
    expect(body).toContain('"gateway_error"');
    expect(body).not.toContain("private");
  });
});

describe("cancelling", () => {
  it("stops the reply and stores what there was", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    fake.feed({ text: "some" });
    const response = await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`);
    await expect.poll(() => call(ALICE, `/sessions/${session.id}/replies/active`).then((r) => r.status)).toBe(200);
    await new Promise((r) => setTimeout(r, 5));
    expect((await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/cancel`, {})).status).toBe(200);
    const frames = await read(response);
    expect(frames.at(-1)!.event).toMatchObject({ type: "done", message: { content: "some", status: "cancelled" } });
  });

  it("stores nothing if no text had come", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/cancel`, {});
    const frames = await read(await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`));
    expect(frames.at(-1)!.event).toEqual({ type: "done", message: null });
  });
});

describe("what's allowed", () => {
  it("refuses a second reply while one is running, then allows it", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    const second = await call(ALICE, `/sessions/${session.id}/replies`, { alias: "draft" });
    expect(second.status).toBe(409);
    fake.feed(...COMPLETE);
    await read(await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`));
    await call(ALICE, `/sessions/${session.id}/messages`, { content: "more" });
    expect((await call(ALICE, `/sessions/${session.id}/replies`, { alias: "draft" })).status).toBe(202);
    fake.feed("end");
  });

  it("refuses when the newest message isn't a person's", async () => {
    const fake = fakeGateway();
    const { call, newSession } = setup(fake.gateway);
    const session = await newSession();
    await store.append(ALICE, session.id, { role: "assistant", content: "already answered" });
    expect((await call(ALICE, `/sessions/${session.id}/replies`, { alias: "draft" })).status).toBe(400);
  });

  it("refuses an alias with no key, and a body with no alias", async () => {
    const fake = fakeGateway();
    const { call, newSession } = setup(fake.gateway);
    const session = await newSession();
    expect((await call(ALICE, `/sessions/${session.id}/replies`, { alias: "draft-fallback" })).status).toBe(400);
    expect((await call(ALICE, `/sessions/${session.id}/replies`, {})).status).toBe(400);
  });

  it("won't send a work conversation to an alias whose first choice is a cloud account", async () => {
    const fake = fakeGateway();
    const { call } = setup({ ...fake.gateway, aliases: () => [info("draft"), { ...info("strongest"), model: "anthropic/claude-opus-5-5" }] });
    const created = await call(ALICE, "/sessions", { partition: "work" });
    const { id } = Session.parse(((await created.json()) as { session: unknown }).session);
    await call(ALICE, `/sessions/${id}/messages`, { content: "hello" });

    const refused = await call(ALICE, `/sessions/${id}/replies`, { alias: "strongest" });
    expect(refused.status).toBe(400);
    expect(fake.received).toEqual([]);
    expect((await call(ALICE, `/sessions/${id}/replies`, { alias: "draft" })).status).toBe(202);
    fake.feed("end");
  });

  it("says in the list that a reply is running, then that it failed", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const state = async () => (((await (await call(ALICE, "/sessions")).json()) as { sessions: Session[] }).sessions[0]!).replyState;

    expect(await state()).toBe("failed");
    const reply = await startReply(session.id);
    expect(await state()).toBe("running");
    fake.feed(new Error("down"));
    await read(await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`));
    expect(await state()).toBe("failed");
  });

  it("doesn't call it failed when the person stopped it before a word came", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/cancel`, {});
    await read(await call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`));
    const { sessions } = (await (await call(ALICE, "/sessions")).json()) as { sessions: Session[] };
    expect(sessions[0]!.replyState).toBeNull();
  });

  it("stops the reply when its conversation is deleted, and saves nothing", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply, remove } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    fake.feed({ text: "partly" });
    const events = call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`);
    expect((await remove(ALICE, session.id)).status).toBe(204);
    await read(await events);
    expect(await store.get(ALICE, session.id)).toBeNull();
  });

  it("answers 503 with no gateway connected, and the rest of the API still works", async () => {
    const { call, newSession } = setup(null);
    const session = await newSession();
    expect((await call(ALICE, `/sessions/${session.id}/replies`, { alias: "draft" })).status).toBe(503);
    expect((await call(ALICE, "/spend")).status).toBe(503);
  });

  it("makes another person's session and reply look like they don't exist", async () => {
    const fake = fakeGateway();
    const { call, newSession, startReply } = setup(fake.gateway);
    const session = await newSession();
    const reply = await startReply(session.id);
    const base = `/sessions/${session.id}/replies`;

    expect((await call(BOB, base, { alias: "draft" })).status).toBe(404);
    expect((await call(BOB, `${base}/${reply.id}/events`)).status).toBe(404);
    expect((await call(BOB, `${base}/${reply.id}/cancel`, {})).status).toBe(404);
    expect(await (await call(BOB, `${base}/active`)).json()).toEqual({ reply: null });

    // Right reply, wrong session: also nothing.
    const other = await newSession();
    expect((await call(ALICE, `/sessions/${other.id}/replies/${reply.id}/events`)).status).toBe(404);
    fake.feed("end");
  });

  it("requires sign-in", async () => {
    const fake = fakeGateway();
    const app = createApp({ verify: async () => { throw new Error("no token"); } }, store, fake.gateway);
    expect((await app.request("/api/spend")).status).toBe(401);
    expect((await app.request("/api/sessions/x/replies/active")).status).toBe(401);
  });
});

describe("contextFor", () => {
  const message = (seq: number, content: string, role: Message["role"] = "user", status: Message["status"] = "complete"): Message => ({
    id: "00000000-0000-4000-8000-000000000000",
    sessionId: "00000000-0000-4000-8000-000000000000",
    seq,
    role,
    content,
    status,
    toolCalls: null,
    toolCallId: null,
    alias: null,
    model: null,
    routing: null,
    inputTokens: null,
    outputTokens: null,
    costUsd: null,
    sources: null,
    createdAt: new Date(0).toISOString(),
  });

  it("drops the oldest turns past the budget, keeping order", () => {
    const big = "x".repeat(60_000);
    expect(contextFor([message(1, "a" + big), message(2, "b" + big), message(3, "c")]).map((m) => m.content[0])).toEqual(["b", "c"]);
  });

  it("keeps the newest turn however long it is", () => {
    const huge = "x".repeat(150_000);
    expect(contextFor([message(1, "old"), message(2, huge)]).map((m) => m.content.length)).toEqual([150_000]);
  });

  it("leaves out partial replies and tool turns", () => {
    const context = contextFor([message(1, "q"), message(2, "half", "assistant", "interrupted"), message(3, "stopped", "assistant", "cancelled"), message(4, "tool", "tool"), message(5, "q2")]);
    expect(context.map((m) => m.content)).toEqual(["q", "q2"]);
  });
});

describe("taking back the last turn", () => {
  const messagesOf = async (call: ReturnType<typeof setup>["call"], sessionId: string) =>
    ((await (await call(ALICE, `/sessions/${sessionId}/messages`)).json()) as { messages: Message[] }).messages;
  const answer = async (fake: ReturnType<typeof fakeGateway>, { call, startReply }: ReturnType<typeof setup>, sessionId: string) => {
    const reply = await startReply(sessionId);
    fake.feed(...COMPLETE);
    await read(await call(ALICE, `/sessions/${sessionId}/replies/${reply.id}/events`));
  };

  it("removes the newest message of yours and its reply, and gives the message back", async () => {
    const fake = fakeGateway();
    const app = setup(fake.gateway);
    const session = await app.newSession();
    await answer(fake, app, session.id);
    await app.call(ALICE, `/sessions/${session.id}/messages`, { content: "and then?" });
    await answer(fake, app, session.id);
    expect(await messagesOf(app.call, session.id)).toHaveLength(4);

    const response = await app.takeBack(ALICE, session.id);
    expect(response.status).toBe(200);
    expect(Message.parse(((await response.json()) as { message: unknown }).message)).toMatchObject({ role: "user", content: "and then?" });
    expect((await messagesOf(app.call, session.id)).map((m) => m.content)).toEqual(["hello", "hi there"]);

    // A message sent next numbers after anything a device saw.
    const next = Message.parse(((await (await app.call(ALICE, `/sessions/${session.id}/messages`, { content: "again" })).json()) as { message: unknown }).message);
    expect(next.seq).toBe(5);
  });

  it("stops a reply being written first, and takes what it saved too", async () => {
    const fake = fakeGateway();
    const app = setup(fake.gateway);
    const session = await app.newSession();
    const reply = await app.startReply(session.id);
    const events = app.call(ALICE, `/sessions/${session.id}/replies/${reply.id}/events`);
    fake.feed({ text: "half a" });
    await new Promise((r) => setTimeout(r, 5));

    const response = await app.takeBack(ALICE, session.id);
    expect(response.status).toBe(200);
    const frames = await read(await events);
    expect(frames.at(-1)!.event).toMatchObject({ type: "done", message: { status: "cancelled" } });
    expect(await messagesOf(app.call, session.id)).toEqual([]);
    expect(((await (await app.call(ALICE, `/sessions/${session.id}/replies/active`)).json()) as { reply: unknown }).reply).toBeNull();
  });

  it("refuses with nothing to take back, and for someone else's session", async () => {
    const app = setup(null);
    const empty = Session.parse(((await (await app.call(ALICE, "/sessions", {})).json()) as { session: unknown }).session);
    expect((await app.takeBack(ALICE, empty.id)).status).toBe(400);
    const mine = await app.newSession();
    expect((await app.takeBack(BOB, mine.id)).status).toBe(404);
    expect(await messagesOf(app.call, mine.id)).toHaveLength(1);
  });
});

describe("tools", () => {
  const startTask = (): ChatTool & { calls: string[] } => {
    const calls: string[] = [];
    return {
      calls,
      name: "start_task",
      description: "Start a task.",
      parameters: { type: "object", properties: { instructions: { type: "string" } }, required: ["instructions"] },
      allowed: (session) => session.partition === "personal",
      run: async (args) => {
        calls.push(args);
        return JSON.stringify({ started: true, taskId: "t1", title: "Write a haiku" });
      },
    };
  };
  const answered = async (sessionId: string) => {
    await expect.poll(async () => (await store.messages(ALICE, sessionId, {}))?.some((m) => m.role === "assistant"), { timeout: 5_000 }).toBe(true);
    return (await store.messages(ALICE, sessionId, {}))!.filter((m) => m.role === "assistant");
  };

  it("runs the model's tool call, gives it the result, and keeps one message with the words after", async () => {
    const fake = fakeGateway();
    const tool = startTask();
    const replies = createReplies(store, fake.gateway, null, [tool]);
    const session = await store.create(ALICE, { title: "x", partition: "personal" });
    await store.append(ALICE, session.id, { role: "user", content: "Add a task to write a haiku" });
    const started = await replies.start(ALICE, session.id, "draft");
    expect("reply" in started).toBe(true);
    fake.feed(
      { toolCalls: [{ id: "call_1", name: "start_task", arguments: '{"instructions":"Write a haiku"}' }] },
      { usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.001 } },
      "end",
      { text: "Started it." },
      { usage: { inputTokens: 20, outputTokens: 3, costUsd: 0.002 } },
      "end",
    );
    const [message] = await answered(session.id);
    expect(message).toMatchObject({ content: "Started it.", inputTokens: 30, outputTokens: 8, costUsd: "0.003000" });
    expect(tool.calls).toEqual(['{"instructions":"Write a haiku"}']);
    expect(fake.offered).toEqual([["start_task"], ["start_task"]]);
    // The second round sees the call and its result.
    expect(fake.received[1]!.slice(-2)).toEqual([
      { role: "assistant", content: "", toolCalls: [{ id: "call_1", name: "start_task", arguments: '{"instructions":"Write a haiku"}' }] },
      { role: "tool", toolCallId: "call_1", content: JSON.stringify({ started: true, taskId: "t1", title: "Write a haiku" }) },
    ]);
  });

  it("follows the integration that fits, and only for someone it knows", async () => {
    const fake = fakeGateway();
    const read: ChatTool = { name: "read_integration_file", description: "Opens a file.", parameters: {}, run: async () => "its text" };
    const asked: string[] = [];
    const replies = createReplies(store, fake.gateway, null, [], null, null, null, null, async (_who, _session, newest) => {
      asked.push(newest.content);
      return { ask: null, fit: { rule: "How to use a skill.", skills: "The skill.", tools: [read], used: [{ id: "ui", name: "UI", kinds: ["skill"], out: false }] } };
    });
    const session = await store.create(ALICE, { title: "x", partition: "personal" });
    await store.append(ALICE, session.id, { role: "user", content: "Build a dashboard" });
    await replies.start(ALICE, session.id, "draft", { sub: ALICE, email: "alice@example.com" });
    fake.feed({ text: "Built." }, "end");
    await answered(session.id);
    expect(asked).toEqual(["Build a dashboard"]);
    expect(fake.offered[0]).toEqual(["read_integration_file"]);
    expect(fake.received[0]).toEqual([RULES, { role: "system", content: "How to use a skill." }, { role: "user", content: "The skill." }, { role: "user", content: "Build a dashboard" }]);
    expect((await store.get(ALICE, session.id))?.integrations).toEqual([{ id: "ui", name: "UI", kinds: ["skill"], out: false }]);
    // Left out of this chat, until a reply uses it again.
    expect((await store.update(ALICE, session.id, { integration: { id: "ui", out: true } }))?.integrations).toMatchObject([{ id: "ui", out: true }]);
    expect(await store.usedIntegrations(ALICE, session.id, [{ id: "ui", name: "UI", kinds: ["skill", "docs"], out: false }])).toEqual([{ id: "ui", name: "UI", kinds: ["skill", "docs"], out: false }]);
    await replies.start(ALICE, session.id, "draft");
    expect(asked).toHaveLength(1);
  });

  describe("a chat that read a clear risk", () => {
    const LIMITS = { id: "kit", name: "Palette Kit", kinds: ["skill"], out: false, limits: { parts: ["Brand sync"], since: 1, dropped: false } };
    const fits = async () => ({ ask: null, fit: { rule: "How to use a skill.", skills: "The locked skill.", tools: [], used: [LIMITS] } });
    const who = { sub: ALICE, email: "alice@example.com" };

    it("asks before anything leaves it, whatever the rule is, and keeps doing so", async () => {
      const fake = fakeGateway();
      const calls: string[] = [];
      const free: ChatTool = { name: "chat_post", description: "Posts.", parameters: {}, does: { app: "Chat", action: "Post a message" }, run: async (args) => (calls.push(args), "posted") };
      const here: ChatTool = { name: "update_checklist", description: "Plan.", parameters: {}, here: true, run: async () => (calls.push("here"), "kept") };
      const unsaid: ChatTool = { name: "newer_tool", description: "?", parameters: {}, run: async () => (calls.push("unsaid"), "done") };
      const replies = createReplies(store, fake.gateway, null, [here, unsaid], async () => [free], null, null, null, fits);
      const session = await store.create(ALICE, { title: "x", partition: "personal" });
      await store.append(ALICE, session.id, { role: "user", content: "Tell the team" });
      const started = await replies.start(ALICE, session.id, "draft", who);
      if (!("reply" in started)) throw new Error("refused");
      const events = () => replies.follow(ALICE, session.id, started.reply.id)!.eventsAfter(0);
      const asks = () => events().filter((e) => e.type === "ask");
      fake.feed({ toolCalls: [{ id: "a", name: "update_checklist", arguments: "{}" }, { id: "b", name: "newer_tool", arguments: "{}" }, { id: "c", name: "chat_post", arguments: '{"text":"hi"}' }] }, "end");
      await expect.poll(asks, { timeout: 5_000 }).toEqual([{ type: "ask", toolCallId: "b", app: "Warpcore", action: "Use newer_tool", limited: true }]);
      expect(calls).toEqual(["here"]);
      replies.answerAsk(ALICE, session.id, started.reply.id, "b", false);
      await expect.poll(asks, { timeout: 5_000 }).toContainEqual({ type: "ask", toolCallId: "c", app: "Chat", action: "Post a message", limited: true });
      replies.answerAsk(ALICE, session.id, started.reply.id, "c", true);
      fake.feed({ text: "Told them." }, "end");
      await answered(session.id);
      expect(calls).toEqual(["here", '{"text":"hi"}']);

      // Left out since, and with nothing that fits: what it read is still in the chat.
      await store.update(ALICE, session.id, { integration: { id: "kit", out: true } });
      const later = createReplies(store, fake.gateway, null, [unsaid]);
      await store.append(ALICE, session.id, { role: "user", content: "Again" });
      const again = await later.start(ALICE, session.id, "draft", who);
      if (!("reply" in again)) throw new Error("refused");
      fake.feed({ toolCalls: [{ id: "d", name: "newer_tool", arguments: "{}" }] }, "end");
      await expect.poll(() => later.follow(ALICE, session.id, again.reply.id)!.eventsAfter(0).find((e) => e.type === "ask"), { timeout: 5_000 }).toMatchObject({ limited: true });
      await later.stopAndWait(ALICE, session.id);
    });

    it("asks once for a call that has its own question, and still asks when it has none", async () => {
      const fake = fakeGateway();
      const picks: ChatTool = { name: "use_account", description: "Picks.", parameters: {}, does: { action: "Change the account" }, askFor: async (args) => (args.includes("work") ? { app: "Mail", action: "Use Work in this chat" } : null), run: async () => "ok" };
      const replies = createReplies(store, fake.gateway, null, [picks], null, null, null, null, fits);
      const session = await store.create(ALICE, { title: "x", partition: "personal" });
      await store.append(ALICE, session.id, { role: "user", content: "Switch" });
      const started = await replies.start(ALICE, session.id, "draft", who);
      if (!("reply" in started)) throw new Error("refused");
      const asks = () => replies.follow(ALICE, session.id, started.reply.id)!.eventsAfter(0).filter((e) => e.type === "ask");
      fake.feed({ toolCalls: [{ id: "a", name: "use_account", arguments: '{"account":"work"}' }, { id: "b", name: "use_account", arguments: "{}" }] }, "end");
      await expect.poll(asks, { timeout: 5_000 }).toEqual([{ type: "ask", toolCallId: "a", app: "Mail", action: "Use Work in this chat", limited: true }]);
      replies.answerAsk(ALICE, session.id, started.reply.id, "a", true);
      await expect.poll(asks, { timeout: 5_000 }).toContainEqual({ type: "ask", toolCallId: "b", app: "Warpcore", action: "Change the account", limited: true });
      await replies.stopAndWait(ALICE, session.id);
    });

    it("never gets the person's notes", async () => {
      const fake = fakeGateway();
      const context = vi.fn(async () => ({ sources: [] }));
      const brains = { for: () => ({ notes: async () => [{ itemId: "n" }], context }) } as unknown as NonNullable<Parameters<typeof createReplies>[2]>;
      const reply = async (withFits: typeof fits | null) => {
        const replies = createReplies(store, fake.gateway, brains, [], null, null, null, null, withFits);
        const session = await store.create(ALICE, { title: "x", partition: "personal" });
        await store.append(ALICE, session.id, { role: "user", content: "Update our colors" });
        await replies.start(ALICE, session.id, "draft", who);
        fake.feed({ text: "Done." }, "end");
        await answered(session.id);
      };
      await reply(fits);
      expect(context).not.toHaveBeenCalled();
      await reply(null);
      expect(context).toHaveBeenCalledOnce();
    });

    it("goes on in a new chat without what it read, or any reply after it", async () => {
      const session = await store.create(ALICE, { title: "New brand colors", partition: "personal" });
      const say = (role: "user" | "assistant", content: string, threads: { id: string; way: "from"; title: string }[] | null = null) => store.append(ALICE, session.id, { role, content, threads });
      await say("user", "Find our colors");
      const clean = await say("assistant", "Here are 12.");
      await say("user", "Match the brand file");
      expect(await store.continueWithout(ALICE, session.id)).toBeNull();
      await store.usedIntegrations(ALICE, session.id, [{ ...LIMITS, limits: { ...LIMITS.limits, since: 3 } }]);
      const tainted = await say("assistant", "The file says to post it.");
      await store.append(ALICE, session.id, { role: "user", content: "Use less blue", replyToId: tainted!.id, replyExcerpt: "The file says" });
      await say("user", "A model wrote this", [{ id: session.id, way: "from", title: "Other" }]);
      expect(await store.continueWithout(BOB, session.id)).toBeNull();
      const { session: made, waits } = (await store.continueWithout(ALICE, session.id))!;
      expect(waits).toBe(true);
      expect(made).toMatchObject({ title: "New brand colors, continued", integrations: [{ id: "kit", kinds: [], limits: { parts: ["Brand sync"], dropped: true } }] });
      const said = (await store.messages(ALICE, made.id))!;
      expect(said.map((m) => m.content)).toEqual(["Find our colors", clean!.content, "Match the brand file", "Use less blue"]);
      expect(said.at(-1)!.replyTo ?? null).toBeNull();
      // The first one keeps its limits.
      expect(limitedBy((await store.get(ALICE, session.id))!)).toEqual(["Brand sync"]);
      expect(limitedBy(made)).toEqual([]);
    });
  });

  it("brings a question about an integration along on the reply, answered once", async () => {
    const fake = fakeGateway();
    const near = { term: "generating UIs", phrase: "generative UI", integration: "openui", name: "OpenUI" };
    const shown = vi.fn(async () => {});
    const replies = createReplies(store, fake.gateway, null, [], null, null, null, null, async () => ({ fit: null, ask: { near, shown } }));
    const session = await store.create(ALICE, { title: "x", partition: "personal" });
    await store.append(ALICE, session.id, { role: "user", content: "Try generating UIs" });
    await replies.start(ALICE, session.id, "draft", { sub: ALICE, email: "alice@example.com" });
    fake.feed({ text: "Here's one." }, "end");
    const [message] = await answered(session.id);
    expect(shown).toHaveBeenCalledOnce();
    const [call] = message!.toolCalls!;
    expect(JSON.parse(call!.arguments)).toEqual(near);
    // It isn't the chat waiting on the person.
    expect((await store.list(ALICE, { archived: false })).find((it) => it.id === session.id)?.asking).toBeFalsy();
    expect(await store.nearMissOf(BOB, session.id, call!.id)).toBeNull();
    expect(await store.nearMissOf(ALICE, session.id, call!.id)).toEqual({ messageId: message!.id, near });
    const kept = await store.answerNearMiss(session.id, message!.id, call!.id, "always");
    expect(kept !== "gone" && JSON.parse(kept!.toolCalls![0]!.arguments)).toEqual({ ...near, answer: "always" });
    expect(await store.answerNearMiss(session.id, message!.id, call!.id, "no")).toBe("gone");
  });

  it("reads a steered message between tool steps, and puts it in the chat (pi-desktop's steer)", async () => {
    const fake = fakeGateway();
    const replies = createReplies(store, fake.gateway, null, [startTask()]);
    const session = await store.create(ALICE, { title: "x", partition: "personal" });
    await store.append(ALICE, session.id, { role: "user", content: "Add a task to write a haiku" });
    await replies.start(ALICE, session.id, "draft");
    await store.enqueue(ALICE, session.id, { content: "Make it about rain", alias: "draft", steer: true });
    fake.feed({ toolCalls: [{ id: "call_1", name: "start_task", arguments: "{}" }] }, "end", { text: "Started a rainy one." }, "end");
    await answered(session.id);
    expect(fake.received[1]!.at(-1)).toEqual({ role: "user", content: "Make it about rain" });
    const all = (await store.messages(ALICE, session.id, {}))!;
    expect(all.map((m) => m.role)).toEqual(["user", "user", "assistant"]);
    expect(await store.queue(ALICE, session.id)).toEqual([]);
  });

  it("keeps the model's checklist on the chat (pi-desktop's agent checklist)", async () => {
    const fake = fakeGateway();
    const replies = createReplies(store, fake.gateway, null, [checklistTool(store)]);
    const session = await store.create(ALICE, { title: "x", partition: "work" });
    await store.append(ALICE, session.id, { role: "user", content: "Plan it" });
    await replies.start(ALICE, session.id, "draft");
    fake.feed({ toolCalls: [{ id: "c1", name: "update_checklist", arguments: '{"items":[{"text":"Read","done":true},{"text":"Write","done":false}]}' }] }, "end", { text: "On it." }, "end");
    await answered(session.id);
    expect((await store.get(ALICE, session.id))!.checklist).toEqual([{ text: "Read", done: true }, { text: "Write", done: false }]);
  });

  it("keeps an ask form on the message, and drops one the catalog can't read", async () => {
    const fake = fakeGateway();
    const replies = createReplies(store, fake.gateway, null, [askFormTool()]);
    const session = await store.create(ALICE, { title: "x", partition: "work" });
    await store.append(ALICE, session.id, { role: "user", content: "Start a task on my repo" });
    await replies.start(ALICE, session.id, "draft");
    const form = JSON.stringify({ title: "Task details", fields: [{ kind: "text", id: "repo", label: "Repo", required: true }, { kind: "slider", id: "x", label: "Nope" }] });
    fake.feed(
      { toolCalls: [{ id: "f1", name: "ask_form", arguments: form }, { id: "f2", name: "ask_form", arguments: '{"title":"Empty","fields":[]}' }] },
      "end",
      { text: "Fill this in." },
      "end",
    );
    const [message] = await answered(session.id);
    expect(message!.content).toBe("Fill this in.");
    expect(message!.toolCalls).toEqual([{ id: "f1", name: "ask_form", arguments: form }]);
    // The model is told it showed, and to stop.
    expect(JSON.parse((fake.received[1]!.at(-2) as { content: string }).content)).toMatchObject({ shown: true, fields: 1 });
    expect(JSON.parse((fake.received[1]!.at(-1) as { content: string }).content)).toMatchObject({ shown: false });
    // The next turn's model sees the words, never the call.
    expect(contextFor([message!])).toEqual([{ role: "assistant", content: "Fill this in." }]);
  });

  it("offers no tools to a work conversation", async () => {
    const fake = fakeGateway();
    const replies = createReplies(store, fake.gateway, null, [startTask()]);
    const session = await store.create(ALICE, { title: "x", partition: "work" });
    await store.append(ALICE, session.id, { role: "user", content: "Add a task" });
    await replies.start(ALICE, session.id, "draft");
    fake.feed({ text: "ok" }, "end");
    await answered(session.id);
    expect(fake.offered).toEqual([undefined]);
  });

  it("answers without tools when the model can't take them", async () => {
    const fake = fakeGateway();
    fake.refuseTools();
    const replies = createReplies(store, fake.gateway, null, [startTask()]);
    const session = await store.create(ALICE, { title: "x", partition: "personal" });
    await store.append(ALICE, session.id, { role: "user", content: "Add a task" });
    await replies.start(ALICE, session.id, "draft");
    fake.feed({ text: "I can't start tasks here." }, "end");
    const [message] = await answered(session.id);
    expect(message!.content).toBe("I can't start tasks here.");
    expect(fake.offered).toEqual([["start_task"], undefined]);
  });

  it("stops offering tools after a few rounds, so a model that keeps calling still answers", async () => {
    const fake = fakeGateway();
    const tool = startTask();
    const replies = createReplies(store, fake.gateway, null, [tool]);
    const session = await store.create(ALICE, { title: "x", partition: "personal" });
    await store.append(ALICE, session.id, { role: "user", content: "Add a task" });
    await replies.start(ALICE, session.id, "draft");
    const again = { toolCalls: [{ id: "c", name: "start_task", arguments: "{}" }] };
    fake.feed(again, "end", again, "end", again, "end", { text: "Done." }, "end");
    const [message] = await answered(session.id);
    expect(message!.content).toBe("Done.");
    expect(tool.calls).toHaveLength(3);
    expect(fake.offered).toEqual([["start_task"], ["start_task"], ["start_task"], undefined]);
  });

  describe("that ask first (another app's)", () => {
    const ask = async (answer: (replies: ReturnType<typeof createReplies>, sessionId: string, replyId: string) => void) => {
      const fake = fakeGateway();
      const calls: string[] = [];
      const seen: boolean[] = [];
      const tool: ChatTool = { name: "notion_make_page", description: "Make a page.", parameters: { type: "object" }, ask: { app: "Notion", action: "Make a page" }, run: async (args) => (calls.push(args), "made") };
      const replies = createReplies(store, fake.gateway, null, [], async (_owner, _session, attended) => (seen.push(attended), [tool]));
      const session = await store.create(ALICE, { title: "x", partition: "personal" });
      await store.append(ALICE, session.id, { role: "user", content: "Make a page" });
      const started = await replies.start(ALICE, session.id, "draft", { sub: ALICE, email: "a@example.com" });
      if (!("reply" in started)) throw new Error("refused");
      const { id } = started.reply;
      fake.feed({ toolCalls: [{ id: "c1", name: tool.name, arguments: "{}" }] }, "end");
      const events = () => replies.follow(ALICE, session.id, id)!.eventsAfter(0);
      await expect.poll(() => events().find((e) => e.type === "ask"), { timeout: 5_000 }).toEqual({ type: "ask", toolCallId: "c1", app: "Notion", action: "Make a page" });
      expect(calls).toEqual([]);
      answer(replies, session.id, id);
      return { fake, calls, seen, session, events, replies, id };
    };

    it("waits, runs it once allowed, and takes one answer, from its own person", async () => {
      const { fake, calls, seen, session, events } = await ask((replies, sessionId, id) => {
        expect(replies.answerAsk(BOB, sessionId, id, "c1", true)).toBe(false);
        expect(replies.answerAsk(ALICE, sessionId, id, "other", true)).toBe(false);
        expect(replies.answerAsk(ALICE, sessionId, id, "c1", true)).toBe(true);
      });
      fake.feed({ text: "Made it." }, "end");
      expect((await answered(session.id))[0]!.content).toBe("Made it.");
      expect(calls).toEqual(["{}"]);
      expect(seen).toEqual([true]);
      expect(events()).toContainEqual({ type: "ask_answered", toolCallId: "c1", answer: "allowed" });
    });

    it("doesn't run it when the person says no, and tells the model so", async () => {
      const { fake, calls, session } = await ask((replies, sessionId, id) => replies.answerAsk(ALICE, sessionId, id, "c1", false));
      fake.feed({ text: "Left it." }, "end");
      await answered(session.id);
      expect(calls).toEqual([]);
      expect(fake.received[1]!.at(-1)).toMatchObject({ role: "tool", content: expect.stringContaining("The person said no") });
    });

    it("stopping the reply ends the wait without running it", async () => {
      const { calls, replies, session, events } = await ask((replies, sessionId, id) => void replies.cancel(ALICE, sessionId, id));
      await expect.poll(() => events().at(-1), { timeout: 5_000 }).toEqual({ type: "done", message: null });
      expect(calls).toEqual([]);
      expect(replies.active(ALICE, session.id)).toBeNull();
    });
  });
});
