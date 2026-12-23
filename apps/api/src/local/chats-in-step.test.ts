import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AccessVariables } from "../access";
import type { Db } from "../db/client";
import { projects as projectTable, sessions as sessionTable } from "../db/schema";
import { createContinue } from "../projects/continue";
import { projectRoutes } from "../projects/routes";
import { createProjectStore } from "../projects/store";
import { createChatCopies } from "../sessions/copies";
import { chatCopyRoutes } from "../sessions/copy-routes";
import { createSessionStore } from "../sessions/store";
import { joinChats, type ChatPair } from "./chats-in-step";
import { joinProjects, type Pair } from "./projects-in-step";

/** Two databases, as in life: the desktop app's and the server's, which is asked over its real routes. */
const open = async () => {
  const client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
  const db = drizzle(client) as unknown as Db;
  return { db, chats: createSessionStore(db), copies: createChatCopies(db), projects: createProjectStore(db), moving: createContinue(db) };
};
let mac: Awaited<ReturnType<typeof open>>;
let server: Awaited<ReturnType<typeof open>>;
const [MAC, ANA] = ["local", "ana"];
let app: Hono<{ Variables: AccessVariables }>;
const busyThere = new Set<string>();
beforeAll(async () => {
  [mac, server] = await Promise.all([open(), open()]);
  app = new Hono<{ Variables: AccessVariables }>()
    .use("*", async (c, next) => {
      c.set("identity", { email: "ana@example.com", sub: c.req.header("x-sub") ?? ANA });
      await next();
    })
    .route("/projects", projectRoutes(server.projects))
    .route("/sync", chatCopyRoutes({ copies: server.copies, busy: (_, id) => busyThere.has(id) }, { off: false }))
    .delete("/sessions/:id", async (c) => ((await server.chats.remove(ANA, c.req.param("id"))) ? c.body(null, 204) : c.json({}, 404)));
}, 60_000);

let projects: Pair[] = [];
let chats: ChatPair[] = [];
let sent: string[] = [];
beforeEach(async () => {
  for (const { db } of [mac, server]) {
    await db.delete(sessionTable);
    await db.delete(projectTable);
  }
  [projects, chats] = [[], []];
  busyThere.clear();
});
const ask = async (path: string, send?: { method: string; body?: unknown }) => {
  if (send) sent.push(`${send.method} ${path}`);
  const res = await app.request(path, send ? { method: send.method, ...(send.body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(send.body) } : {}) } : undefined);
  if (res.status === 404 || res.status === 409) return null;
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res.status === 204 ? {} : res.json();
};
const join = async (busy: (id: string) => boolean = () => false) => {
  sent = [];
  projects = await joinProjects({ store: mac.projects, sub: MAC, ask, pairs: projects });
  await joinChats({ copies: mac.copies, store: mac.chats, sub: MAC, ask, pairs: chats, projects, busy, computer: "Voyager", keep: async (next) => void (chats = next) });
};
type Side = typeof mac;
const subOf = (side: Side) => (side === mac ? MAC : ANA);
const chat = async (side: Side, title: string, words: string[], projectTag?: string) => {
  const made = await side.chats.create(subOf(side), { title, partition: "personal", projectTag });
  for (const it of words) await say(side, made.id, it);
  return made.id;
};
const say = (side: Side, id: string, content: string) => side.chats.append(subOf(side), id, { role: content.startsWith("A:") ? "assistant" : "user", content });
const words = async (side: Side, id: string) => (await side.chats.messages(subOf(side), id))?.map((it) => it.content) ?? null;
const titles = async (side: Side) => (await side.chats.list(subOf(side))).map((it) => it.title).sort();

describe("chats here and on the person's server", () => {
  it("each side gets the other's, whole, in the right project, and then has nothing more to say", async () => {
    const a = await chat(mac, "Tide tables", ["When is high tide?", "A: At six."], "Harbour");
    const b = await chat(server, "Seed order", ["Which beans?", "A: Runner beans."], "Garden");
    await chat(mac, "Nothing said", []);
    await join();
    expect(await words(server, a)).toEqual(["When is high tide?", "A: At six."]);
    expect(await words(mac, b)).toEqual(["Which beans?", "A: Runner beans."]);
    expect((await server.chats.get(ANA, a))!).toMatchObject({ title: "Tide tables", projectTag: "Harbour", lastSeq: 2 });
    expect((await mac.chats.get(MAC, b))!.projectTag).toBe("Garden");
    expect(await titles(server)).toEqual(["Seed order", "Tide tables"]);
    await join();
    expect(sent).toEqual([]);
  });

  it("carries on on either side, and takes back what was taken back", async () => {
    const id = await chat(mac, "Tide", ["One", "A: 1"]);
    await join();
    await say(server, id, "Two");
    await say(server, id, "A: 2");
    await join();
    expect(await words(mac, id)).toEqual(["One", "A: 1", "Two", "A: 2"]);
    await mac.chats.removeLastTurn(MAC, id);
    await join();
    expect(await words(server, id)).toEqual(["One", "A: 1"]);
    await say(mac, id, "Three");
    await join();
    expect(await words(server, id)).toEqual(["One", "A: 1", "Three"]);
  });

  it("never mixes what was said on both while apart: each stays whole", async () => {
    const id = await chat(mac, "Plan", ["Start"]);
    await join();
    await say(mac, id, "On the plane");
    await say(server, id, "On the phone");
    await join();
    expect(await words(mac, id)).toEqual(["Start", "On the phone"]);
    await join();
    for (const side of [mac, server]) {
      expect(await titles(side)).toEqual(["Plan", "Plan (from Voyager)"]);
      const twin = (await side.chats.list(subOf(side))).find((it) => it.title !== "Plan")!;
      expect(await words(side, twin.id)).toEqual(["Start", "On the plane"]);
      expect(await words(side, id)).toEqual(["Start", "On the phone"]);
    }
    await join();
    expect(sent).toEqual([]);
  });

  it("joins names, pins and moves made on either side", async () => {
    const id = await chat(mac, "Old", ["Hi"], "Garden");
    await join();
    await mac.chats.update(MAC, id, { title: "New name" });
    await server.chats.update(ANA, id, { pinned: true, projectId: null });
    await join();
    expect((await mac.chats.get(MAC, id))!).toMatchObject({ title: "New name", namedBy: "person", projectId: null });
    expect((await mac.chats.get(MAC, id))!.pinnedAt).not.toBeNull();
    expect((await server.chats.get(ANA, id))!.title).toBe("New name");
    await server.chats.update(ANA, id, { archived: true });
    await join();
    expect((await mac.chats.get(MAC, id))!.archivedAt).not.toBeNull();
    await join();
    expect(sent).toEqual([]);
  });

  it("deletes on both what one side deleted, unless more was said in it", async () => {
    const [gone, back] = [await chat(mac, "Gone", ["x"]), await chat(mac, "Back", ["y"])];
    const phone = await chat(server, "Phone", ["z"]);
    await join();
    await mac.chats.remove(MAC, gone);
    await mac.chats.remove(MAC, back);
    await say(server, back, "Still here");
    await server.chats.remove(ANA, phone);
    await join();
    expect(await titles(server)).toEqual(["Back"]);
    expect(await words(mac, back)).toEqual(["y", "Still here"]);
    expect(await titles(mac)).toEqual(["Back"]);
  });

  it("keeps the chats of a project deleted on the other side", async () => {
    const id = await chat(mac, "In it", ["x"], "Garden");
    const kept = await chat(mac, "Apart", ["y"]);
    await join();
    await server.projects.remove(ANA, (await server.projects.list(ANA))[0]!.id);
    await join();
    await join();
    expect(await words(mac, id)).toEqual(["x"]);
    expect(await words(server, id)).toBeNull();
    expect(await words(server, kept)).toEqual(["y"]);
  });

  it("fills a server set up again from nothing", async () => {
    const id = await chat(mac, "Only one", ["x"]);
    await join();
    await server.db.delete(sessionTable);
    await join();
    expect(await words(mac, id)).toEqual(["x"]);
    expect(await words(server, id)).toEqual(["x"]);
  });

  it("gives a project one chat of its own, the server's, and keeps the one from here beside it", async () => {
    const [here, there] = [await mac.projects.ensure(MAC, "Garden"), await server.projects.ensure(ANA, "Garden")];
    const [a, b] = [await mac.moving.projectChat(MAC, here), await server.moving.projectChat(ANA, there)];
    await say(mac, a, "From the Mac");
    await say(server, b, "From the phone");
    await join();
    await join();
    await join();
    expect(sent).toEqual([]);
    expect(await mac.moving.projectChat(MAC, here)).toBe(b);
    expect(await server.moving.projectChat(ANA, there)).toBe(a === b ? a : b);
    for (const side of [mac, server]) expect(await titles(side)).toEqual(["Garden", "Garden (from Voyager)"]);
  });

  it("an empty project chat makes room for the one with words", async () => {
    const [here, there] = [await mac.projects.ensure(MAC, "Garden"), await server.projects.ensure(ANA, "Garden")];
    await mac.moving.projectChat(MAC, here);
    const b = await server.moving.projectChat(ANA, there);
    await say(server, b, "Hello");
    await join();
    expect(await titles(mac)).toEqual(["Garden"]);
    expect(await mac.moving.projectChat(MAC, here)).toBe(b);
  });

  it("leaves a chat alone while a reply is being written in it", async () => {
    const [a, b] = [await chat(mac, "Here", ["x"]), await chat(server, "There", ["y"])];
    busyThere.add(b);
    await join((id) => id === a);
    expect([await titles(mac), await titles(server)]).toEqual([["Here"], ["There"]]);
    busyThere.clear();
    await join();
    expect(await titles(mac)).toEqual(["Here", "There"]);
  });

  it("sends a long chat in pieces, and goes on after one that was cut off", async () => {
    const id = await chat(mac, "Long", []);
    const big = "x".repeat(900_000);
    for (let i = 0; i < 5; i++) await say(mac, id, `${i} ${big}`);
    const all = await words(mac, id);
    let puts = 0;
    const real = app;
    const cut = (async (...args: Parameters<typeof real.request>) => {
      if ((args[1] as RequestInit | undefined)?.method === "PUT" && ++puts === 2) throw new Error("the line dropped");
      return real.request(...args);
    }) as typeof real.request;
    app = Object.assign(Object.create(real), { request: cut });
    await expect(join()).rejects.toThrow("dropped");
    app = real;
    expect((await words(server, id))!.length).toBeLessThan(5);
    await join();
    expect(sent.length).toBeGreaterThan(1);
    expect(await words(server, id)).toEqual(all);
    await join();
    expect(sent).toEqual([]);
  });
});

describe("the server's side of it", () => {
  it("never gives or takes another person's chat, and writes nothing on a stale copy", async () => {
    const id = await chat(server, "Ana's", ["secret"]);
    const as = (sub: string, path: string, body?: unknown) => app.request(path, { headers: { "x-sub": sub, "content-type": "application/json" }, ...(body ? { method: "PUT", body: JSON.stringify(body) } : {}) });
    expect(await (await as("bo", "/sync/chats")).json()).toEqual({ chats: [] });
    expect((await as("bo", `/sync/chats/${id}/messages`)).status).toBe(404);
    expect((await as("bo", `/sync/chats/${id}/marks`)).status).toBe(404);
    const head = (await server.copies.heads(ANA))[0]!;
    const put = { chat: { ...head, title: "Taken" }, after: 0, messages: [], more: false };
    for (const expect_ of [null, head.updatedAt]) expect((await as("bo", `/sync/chats/${id}`, { ...put, expect: expect_ })).status).toBe(409);
    expect((await as(ANA, `/sync/chats/${id}`, { ...put, expect: "2020-01-01T00:00:00.000Z" })).status).toBe(409);
    // Someone else's message id, in a chat of one's own.
    const [message] = (await server.copies.messages(ANA, id, 0))!.messages;
    const mine = { ...head, id: "00000000-0000-4000-8000-000000000001", projectId: null };
    expect((await as("bo", `/sync/chats/${mine.id}`, { chat: mine, after: 0, messages: [message], more: false, expect: null })).status).toBe(409);
    expect(await words(server, id)).toEqual(["secret"]);
    expect((await server.db.select().from(sessionTable).where(eq(sessionTable.ownerSub, "bo"))).length).toBe(0);
  });

  it("keeps a work chat out of a personal project", async () => {
    const project = await server.projects.ensure(ANA, "Garden");
    const head = { id: "00000000-0000-4000-8000-000000000002", title: "W", namedBy: null, kind: "conversation", projectId: project.id, partition: "work", lastSeq: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), pinned: false, archived: false, imported: null } as const;
    expect(await server.copies.put(ANA, { chat: head, after: 0, messages: [], more: false, expect: null })).toBe(false);
  });
});
