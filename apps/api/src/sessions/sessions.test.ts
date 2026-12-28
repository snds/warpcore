import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Message, Session } from "@warpcore/contracts";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import type { Db } from "../db/client";
import { createSessionStore, MESSAGE_PAGE } from "./store";

// A real Postgres engine, running the same migration files production runs.
const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const store = createSessionStore(db);
// The token here is simply the viewer's sub: Access itself is covered in access.test.ts.
const app = createApp({ verify: async (sub) => ({ email: `${sub}@example.com`, sub }) }, store);

const ALICE = "alice";
const BOB = "bob";
const NO_SUCH_ID = "00000000-0000-4000-8000-000000000000";

const call = (viewer: string | null, path: string, init: { method?: string; body?: unknown; raw?: string } = {}) =>
  app.request(`/api/sessions${path}`, {
    method: init.method ?? (init.body !== undefined || init.raw !== undefined ? "POST" : "GET"),
    headers: { "content-type": "application/json", ...(viewer ? { [ACCESS_HEADER]: viewer } : {}) },
    body: init.raw ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
  });

const newSession = async (viewer = ALICE, body: unknown = {}) =>
  Session.parse(((await (await call(viewer, "", { body })).json()) as { session: unknown }).session);

beforeAll(async () => {
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
}, 60_000);

beforeEach(async () => {
  await db.execute(sql`truncate sessions cascade`);
});

afterAll(() => client.close());

describe("a question's answer", () => {
  const asked = { role: "assistant" as const, content: "", toolCalls: [{ id: "q1", name: "ask_person", arguments: JSON.stringify({ question: "Where to?", choices: ["Settings", "Help"] }) }] };
  const answer = (viewer: string | null, id: string, body: unknown) => call(viewer, `/${id}/answers`, { body });

  it("is the person's message, once, with nothing to answer it here", async () => {
    const { id } = await newSession();
    await store.append(ALICE, id, asked);
    expect((await answer(BOB, id, { callId: "q1", choice: "Help" })).status).toBe(404);
    expect((await answer(ALICE, id, { callId: "q1" })).status).toBe(400);
    expect((await answer(ALICE, id, { callId: "q1", choice: "Nowhere" })).status).toBe(409);
    const res = await answer(ALICE, id, { callId: "q1", words: "The new page" });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ reply: null, message: { seq: 2, role: "user", content: "The new page", answered: { how: "said", question: "Where to?" } } });
    expect((await answer(ALICE, id, { callId: "q1", choice: "Help" })).status).toBe(409);
  });

  it("opens the question again when it's taken back", async () => {
    const { id } = await newSession();
    await store.append(ALICE, id, asked);
    await answer(ALICE, id, { callId: "q1", choice: "Help" });
    expect((await store.list(ALICE))[0]).toMatchObject({ asking: false, question: null });
    expect((await call(ALICE, `/${id}/turns/last`, { method: "DELETE" })).status).toBe(200);
    expect((await store.list(ALICE))[0]).toMatchObject({ asking: true, question: { callId: "q1" } });
  });
});

describe("sessions", () => {
  it("creates a personal session by default", async () => {
    const session = await newSession();
    expect(session).toMatchObject({ title: null, projectTag: null, partition: "personal", lastSeq: 0 });
  });

  it("keeps a title, a project tag and the work partition", async () => {
    const session = await newSession(ALICE, { title: "Plan", projectTag: "warpcore", partition: "work" });
    expect(await store.get(ALICE, session.id)).toMatchObject({ title: "Plan", projectTag: "warpcore", partition: "work" });
  });

  it("refuses a partition that doesn't exist", async () => {
    expect((await call(ALICE, "", { body: { partition: "shared" } })).status).toBe(400);
  });

  it("refuses a body that isn't JSON", async () => {
    const res = await call(ALICE, "", { raw: "{nope" });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "invalid_request" } });
  });

  it("lists the most recently active first", async () => {
    const first = await newSession();
    const second = await newSession();
    // PGlite's clock can give both writes the same time, and the tie then falls to the random ids.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await store.append(ALICE, first.id, { role: "user", content: "back to this one" });

    const body = (await (await call(ALICE, "")).json()) as { sessions: Session[] };
    expect(body.sessions.map((s) => s.id)).toEqual([first.id, second.id]);
  });
});

describe("messages", () => {
  it("records alias, model, routing, tokens and cost on a turn", async () => {
    const session = await newSession();
    await store.append(ALICE, session.id, { role: "user", content: "hello", alias: "code-deep" });
    await store.append(ALICE, session.id, {
      role: "assistant",
      content: "hi",
      alias: "code-deep",
      model: "local/coder-35b",
      routing: "fallback",
      inputTokens: 12,
      outputTokens: 34,
      costUsd: "0.001250",
    });

    const [, answer] = (await store.messages(ALICE, session.id))!;
    expect(Message.parse(answer)).toMatchObject({
      seq: 2,
      role: "assistant",
      alias: "code-deep",
      model: "local/coder-35b",
      routing: "fallback",
      inputTokens: 12,
      outputTokens: 34,
      costUsd: "0.001250",
    });
  });

  it("keeps tool calls and their results", async () => {
    const session = await newSession();
    const toolCalls = [{ id: "call_1", name: "search", arguments: '{"q":"warpcore"}' }];
    await store.append(ALICE, session.id, { role: "assistant", content: "", toolCalls });
    await store.append(ALICE, session.id, { role: "tool", content: "3 results", toolCallId: "call_1" });

    const [asked, answered] = (await store.messages(ALICE, session.id))!;
    expect(asked!.toolCalls).toEqual(toolCalls);
    expect(answered).toMatchObject({ role: "tool", toolCallId: "call_1" });
  });

  it("numbers turns in order and moves the session's activity", async () => {
    const session = await newSession();
    await store.append(ALICE, session.id, { role: "user", content: "one" });
    await store.append(ALICE, session.id, { role: "user", content: "two" });

    const saved = (await store.get(ALICE, session.id))!;
    expect(saved.lastSeq).toBe(2);
    expect(new Date(saved.updatedAt).getTime()).toBeGreaterThan(new Date(session.updatedAt).getTime());
    expect((await store.messages(ALICE, session.id))!.map((m) => m.content)).toEqual(["one", "two"]);
  });

  it("gives every turn its own number when several arrive at once", async () => {
    const session = await newSession();
    await Promise.all(Array.from({ length: 10 }, (_, i) => store.append(ALICE, session.id, { role: "user", content: `${i}` })));

    const seqs = (await store.messages(ALICE, session.id))!.map((m) => m.seq);
    expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("returns only what came after the last turn a device saw", async () => {
    const session = await newSession();
    for (const content of ["one", "two", "three"]) await store.append(ALICE, session.id, { role: "user", content });

    const body = (await (await call(ALICE, `/${session.id}/messages?after=2`)).json()) as { messages: Message[] };
    expect(body.messages.map((m) => m.content)).toEqual(["three"]);
  });

  it("reads back the page before the oldest a device has, oldest first", async () => {
    const session = await newSession();
    for (let i = 1; i <= 7; i++) await store.append(ALICE, session.id, { role: "user", content: `m${i}` });

    const page = (await (await call(ALICE, `/${session.id}/messages?before=6&limit=3`)).json()) as { messages: Message[] };
    expect(page.messages.map((m) => m.content)).toEqual(["m3", "m4", "m5"]);
    const first = (await (await call(ALICE, `/${session.id}/messages?before=3&limit=3`)).json()) as { messages: Message[] };
    expect(first.messages.map((m) => m.content)).toEqual(["m1", "m2"]);
    expect((await call(ALICE, `/${session.id}/messages?before=0`)).status).toBe(400);
  });

  it("caps a page of messages", async () => {
    const session = await newSession();
    expect((await call(ALICE, `/${session.id}/messages?limit=${MESSAGE_PAGE + 1}`)).status).toBe(400);
    expect((await call(ALICE, `/${session.id}/messages?after=-1`)).status).toBe(400);
  });

  it("saves a person's turn with the alias they chose", async () => {
    const session = await newSession();
    const res = await call(ALICE, `/${session.id}/messages`, { body: { content: "hello", alias: "general" } });

    expect(res.status).toBe(201);
    expect(((await res.json()) as { message: Message }).message).toMatchObject({ seq: 1, role: "user", content: "hello", alias: "general" });
  });

  it("won't let the browser claim to be the assistant, or set a model or cost", async () => {
    const session = await newSession();
    const res = await call(ALICE, `/${session.id}/messages`, {
      body: { content: "trust me", role: "assistant", model: "fake", costUsd: "0", routing: "fake", seq: 99 },
    });

    expect(res.status).toBe(201);
    expect(((await res.json()) as { message: Message }).message).toMatchObject({ seq: 1, role: "user", model: null, routing: null, costUsd: null });
  });

  it.each([
    ["empty", { content: "" }],
    ["too long", { content: "x".repeat(200_001) }],
    ["a NUL character, which Postgres can't store", { content: "a\u0000b" }],
    ["no text", {}],
  ])("refuses a message that is %s", async (_name, body) => {
    const session = await newSession();
    expect((await call(ALICE, `/${session.id}/messages`, { body })).status).toBe(400);
    expect((await store.get(ALICE, session.id))!.lastSeq).toBe(0);
  });
});

describe("changing a conversation", () => {
  const patch = (viewer: string, id: string, body: unknown) => call(viewer, `/${id}`, { method: "PATCH", body });
  const listed = async (query = "") => ((await (await call(ALICE, query)).json()) as { sessions: Session[] }).sessions;

  it("renames and sets a project, without moving it in the list", async () => {
    const session = await newSession();
    const res = await patch(ALICE, session.id, { title: "Renamed", projectTag: "warpcore" });
    expect(res.status).toBe(200);
    const stored = await store.get(ALICE, session.id);
    expect(stored).toMatchObject({ title: "Renamed", projectTag: "warpcore" });
    expect(stored!.updatedAt).toBe(session.updatedAt);
  });

  it("clears a project", async () => {
    const session = await newSession(ALICE, { projectTag: "warpcore" });
    await patch(ALICE, session.id, { projectTag: null });
    expect((await store.get(ALICE, session.id))!.projectTag).toBeNull();
  });

  it.each([
    ["nothing", {}],
    ["an empty title", { title: "" }],
    ["a partition, which never changes", { partition: "work" }],
    ["a title with a NUL character", { title: "a\u0000b" }],
  ])("refuses %s", async (_name, body) => {
    const session = await newSession();
    expect((await patch(ALICE, session.id, body)).status).toBe(400);
  });

  it("pins and unpins", async () => {
    const session = await newSession();
    await patch(ALICE, session.id, { pinned: true });
    expect((await store.get(ALICE, session.id))!.pinnedAt).not.toBeNull();
    await patch(ALICE, session.id, { pinned: false });
    expect((await store.get(ALICE, session.id))!.pinnedAt).toBeNull();
  });

  it("keeps archived conversations apart, until asked for or written in", async () => {
    const kept = await newSession();
    const archived = await newSession();
    await patch(ALICE, archived.id, { archived: true });
    expect((await listed()).map((s) => s.id)).toEqual([kept.id]);
    expect((await listed("?archived=true")).map((s) => s.id)).toEqual([archived.id]);

    await store.append(ALICE, archived.id, { role: "user", content: "back again" });
    expect((await listed("?archived=true"))).toEqual([]);
    expect((await listed()).map((s) => s.id)).toContain(archived.id);
  });

  it("isn't brought back by an assistant turn finishing after it was archived", async () => {
    const session = await newSession();
    await patch(ALICE, session.id, { archived: true });
    await store.append(ALICE, session.id, { role: "assistant", content: "done" });
    expect((await store.get(ALICE, session.id))!.archivedAt).not.toBeNull();
  });

  it("deletes a conversation and its messages", async () => {
    const session = await newSession();
    await store.append(ALICE, session.id, { role: "user", content: "gone soon" });
    expect((await call(ALICE, `/${session.id}`, { method: "DELETE" })).status).toBe(204);
    expect(await store.get(ALICE, session.id)).toBeNull();
    expect((await db.execute(sql`select count(*)::int as n from messages`) as unknown as { rows: { n: number }[] }).rows[0]!.n).toBe(0);
  });

  it("won't change or delete another viewer's conversation", async () => {
    const session = await newSession(ALICE, { title: "Mine" });
    expect((await patch(BOB, session.id, { title: "Theirs" })).status).toBe(404);
    expect((await call(BOB, `/${session.id}`, { method: "DELETE" })).status).toBe(404);
    expect((await store.get(ALICE, session.id))!.title).toBe("Mine");
  });

  it("reports a turn left unanswered or cut off as failed", async () => {
    const answered = await newSession(ALICE, { title: "answered" });
    await store.append(ALICE, answered.id, { role: "user", content: "q" });
    await store.append(ALICE, answered.id, { role: "assistant", content: "a" });
    const unanswered = await newSession(ALICE, { title: "unanswered" });
    await store.append(ALICE, unanswered.id, { role: "user", content: "q" });
    const cutOff = await newSession(ALICE, { title: "cut off" });
    await store.append(ALICE, cutOff.id, { role: "assistant", content: "par", status: "interrupted" });
    const stopped = await newSession(ALICE, { title: "stopped" });
    await store.append(ALICE, stopped.id, { role: "assistant", content: "par", status: "cancelled" });

    const state = Object.fromEntries((await listed()).map((s) => [s.title, s.replyState]));
    expect(state).toEqual({ answered: null, unanswered: "failed", "cut off": "failed", stopped: null });
  });

  it("reports a chat whose newest word is an ask form as asking, until the person answers (audit G4)", async () => {
    const asking = await newSession(ALICE, { title: "asking" });
    await store.append(ALICE, asking.id, { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "ask_form", arguments: "{}" }] });
    const plain = await newSession(ALICE, { title: "plain" });
    await store.append(ALICE, plain.id, { role: "assistant", content: "a" });
    const state = () => listed().then((all) => Object.fromEntries(all.map((s) => [s.title, s.asking])));
    expect(await state()).toEqual({ asking: true, plain: false });
    await store.append(ALICE, asking.id, { role: "user", content: "Answers to “x”:" });
    expect((await state()).asking).toBe(false);
  });
});

describe("search", () => {
  const search = async (viewer: string, q: string) => {
    const res = await call(viewer, `/search?q=${encodeURIComponent(q)}`);
    expect(res.status).toBe(200);
    return ((await res.json()) as { results: { session: Session; snippet: string | null }[] }).results;
  };

  it("finds a title, or message text with the part that matched", async () => {
    const titled = await newSession(ALICE, { title: "Tide tables" });
    const written = await newSession(ALICE, { title: "Other" });
    await store.append(ALICE, written.id, { role: "user", content: `${"padding ".repeat(20)}how do tides work?` });

    const results = await search(ALICE, "tide");
    expect(results.map((r) => r.session.id).sort()).toEqual([titled.id, written.id].sort());
    expect(results.find((r) => r.session.id === titled.id)!.snippet).toBeNull();
    const snippet = results.find((r) => r.session.id === written.id)!.snippet!;
    expect(snippet).toContain("how do tides work?");
    expect(snippet.startsWith("…")).toBe(true);
  });

  it("finds part of a file name, whatever the punctuation", async () => {
    const session = await newSession();
    await store.append(ALICE, session.id, { role: "user", content: "It crashes in apps/web/src/shell.tsx on load" });
    for (const q of ["shell.tsx", "tsx", "SHELL", "web/src", "crash"]) {
      expect((await search(ALICE, q)).map((r) => r.session.id)).toEqual([session.id]);
    }
    expect(await search(ALICE, "tides")).toEqual([]);
  });

  it("needs every word", async () => {
    const session = await newSession();
    await store.append(ALICE, session.id, { role: "user", content: "alpha beta" });
    expect(await search(ALICE, "alpha beta")).toHaveLength(1);
    expect(await search(ALICE, "alpha gamma")).toEqual([]);
  });

  it("takes anything typed as plain words, never as query syntax", async () => {
    const session = await newSession();
    await store.append(ALICE, session.id, { role: "user", content: "drop table" });
    for (const q of ["'", "&&&", "drop' | 'x", ":*", "!()"]) await search(ALICE, q);
    expect(await search(ALICE, "!()")).toEqual([]);
    expect((await store.get(ALICE, session.id))!.lastSeq).toBe(1);
  });

  it("includes archived conversations, and only the viewer's own", async () => {
    const session = await newSession(ALICE, { title: "Secret plan" });
    await store.update(ALICE, session.id, { archived: true });
    expect((await search(ALICE, "secret")).map((r) => r.session.id)).toEqual([session.id]);
    expect(await search(BOB, "secret")).toEqual([]);
  });

  it("can store and search a message longer than a search index allows", async () => {
    const session = await newSession();
    const huge = Array.from({ length: 200_000 }, (_, i) => `word${i}`).join(" ");
    await store.append(ALICE, session.id, { role: "assistant", content: huge });
    expect(await search(ALICE, "word5")).toHaveLength(1);
  });

  it("refuses an empty search", async () => {
    expect((await call(ALICE, "/search?q=")).status).toBe(400);
  });
});

describe("who can see what", () => {
  it("needs a verified viewer for every route", async () => {
    expect((await call(null, "")).status).toBe(401);
    expect((await call(null, "", { body: {} })).status).toBe(401);
    expect((await call(null, `/${NO_SUCH_ID}/messages`)).status).toBe(401);
  });

  it("doesn't list another viewer's sessions", async () => {
    await newSession(ALICE);
    const body = (await (await call(BOB, "")).json()) as { sessions: Session[] };
    expect(body.sessions).toEqual([]);
  });

  it("answers another viewer's session exactly like one that doesn't exist", async () => {
    const session = await newSession(ALICE);
    await store.append(ALICE, session.id, { role: "user", content: "private" });

    for (const [path, init] of [
      [`/${session.id}`, {}],
      [`/${session.id}/messages`, {}],
      [`/${session.id}/messages`, { body: { content: "from bob" } }],
    ] as const) {
      const theirs = await call(BOB, path, init);
      const missing = await call(BOB, path.replace(session.id, NO_SUCH_ID), init);
      expect(theirs.status).toBe(404);
      expect(await theirs.text()).toBe(await missing.text());
    }
    expect((await store.get(ALICE, session.id))!.lastSeq).toBe(1);
  });

  it("answers a malformed id with 404, not a database error", async () => {
    expect((await call(ALICE, "/not-a-uuid")).status).toBe(404);
    expect((await call(ALICE, "/not-a-uuid/messages")).status).toBe(404);
    expect((await call(ALICE, "/not-a-uuid/messages", { body: { content: "hi" } })).status).toBe(404);
  });
});
