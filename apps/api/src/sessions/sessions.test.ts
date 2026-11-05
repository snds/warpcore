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
