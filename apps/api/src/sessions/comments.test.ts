import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { type Comment, notesAsMessage } from "@warpcore/contracts/session-requests";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import type { Db } from "../db/client";
import { createCommentStore } from "./comments";
import { createSessionStore } from "./store";

const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const PLACE = { kind: "line", taskId: "aaaaaaaa-aaaa-4aaa-8aaa-000000000001", path: "src/a.css", line: 9, side: "new", code: "  color: red;" } as const;

const parts: unknown[] = [{ verify: async (sub: string) => ({ sub, email: `${sub}@example.com` }) }, createSessionStore(db)];
parts[37] = createCommentStore(db);
const app = createApp(...(parts as Parameters<typeof createApp>));
const call = async <T>(method: string, path: string, body?: unknown, who = "alice") => {
  const response = await app.request(`/api${path}`, { method, headers: { [ACCESS_HEADER]: who, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: (await response.json().catch(() => null)) as T };
};
const chat = async () => (await call<{ session: { id: string } }>("POST", "/sessions", {})).body.session.id;
const list = async (id: string) => (await call<{ comments: Comment[] }>("GET", `/sessions/${id}/comments`)).body.comments;
const note = async (id: string, body: string) => (await call<{ comment: Comment }>("POST", `/sessions/${id}/comments`, { place: PLACE, body })).body.comment;

beforeAll(() => migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") }));

describe("comments", () => {
  it("keeps a note out of the chat until it's sent, then only the chat has its words", async () => {
    const id = await chat();
    const [one, two] = [await note(id, "Check this."), await note(id, "And this.")];
    expect((await call<{ messages: unknown[] }>("GET", `/sessions/${id}/messages`)).body.messages).toEqual([]);
    expect((await call("PATCH", `/sessions/${id}/comments/${one.id}`, { body: "Check that." })).status).toBe(200);
    const notes = await list(id);
    expect(notes.map((it) => [it.body, it.messageId])).toEqual([["Check that.", null], ["And this.", null]]);
    const content = notesAsMessage(notes);
    expect(content).toBe("src/a.css, line 9: `color: red;`\nCheck that.\n\nsrc/a.css, line 9: `color: red;`\nAnd this.");
    const { message } = (await call<{ message: { id: string } }>("POST", `/sessions/${id}/messages`, { content, comments: [one.id, two.id] })).body;
    expect((await list(id)).map((it) => it.messageId)).toEqual([message.id, message.id]);
    expect((await call("PATCH", `/sessions/${id}/comments/${one.id}`, { body: "x" })).status).toBe(409);
    expect((await call("DELETE", `/sessions/${id}/comments/${one.id}`)).status).toBe(409);
    // Taken back from the chat, they're notes again.
    await createSessionStore(db).removeLastTurn("alice", id);
    expect((await list(id)).map((it) => it.messageId)).toEqual([null, null]);
    expect((await call("DELETE", `/sessions/${id}/comments/${one.id}`)).status).toBe(204);
    expect((await list(id)).map((it) => it.body)).toEqual(["And this."]);
  });

  it("lists a message about a line once, and lets it be resolved and opened again", async () => {
    const id = await chat();
    const { kind: _, ...about } = PLACE;
    const { message } = (await call<{ message: { id: string } }>("POST", `/sessions/${id}/messages`, { content: "Too bright.", about })).body;
    expect(await list(id)).toMatchObject([{ id: message.id, place: PLACE, body: "Too bright.", messageId: message.id, resolved: false }]);
    for (const resolved of [true, false, true]) {
      expect((await call("PATCH", `/sessions/${id}/comments/${message.id}`, { resolved })).status).toBe(200);
      expect((await list(id)).map((it) => it.resolved)).toEqual([resolved]);
    }
  });

  it("is only for the chat's owner, and only within its own chat", async () => {
    const [id, other] = [await chat(), await chat()];
    const mine = await note(id, "Private.");
    expect((await call("GET", `/sessions/${id}/comments`, undefined, "bob")).status).toBe(404);
    expect((await call("POST", `/sessions/${id}/comments`, { place: PLACE, body: "Hi" }, "bob")).status).toBe(404);
    for (const [who, at] of [["bob", id], ["alice", other]] as const) {
      expect((await call("PATCH", `/sessions/${at}/comments/${mine.id}`, { resolved: true }, who)).status).toBe(404);
      expect((await call("DELETE", `/sessions/${at}/comments/${mine.id}`, undefined, who)).status).toBe(404);
    }
    // Another chat's message can't take it along.
    await call("POST", `/sessions/${other}/messages`, { content: "x", comments: [mine.id] });
    expect(await list(id)).toMatchObject([{ body: "Private.", messageId: null, resolved: false }]);
    expect((await call("POST", `/sessions/${id}/comments`, { place: PLACE, body: "  " })).status).toBe(400);
  });
});
