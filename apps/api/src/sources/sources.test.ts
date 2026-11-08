import { resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import type { Db } from "../db/client";
import { createSessionStore } from "../sessions/store";
import { createSealer } from "./seal";
import { createSourceStore } from "./store";

const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const KEY = randomBytes(32).toString("base64");
const sealer = createSealer(KEY);
const store = createSourceStore(db, sealer);
const verify = async (token: string) => ({ email: `${token}@example.com`, sub: token });
const app = createApp({ verify }, createSessionStore(db), null, null, null, undefined, store);
const noKeysApp = createApp({ verify }, createSessionStore(db), null, null, null, undefined, createSourceStore(db, null));

const SECRET = "glpat-very-secret-value";
const call = (viewer: string, method: string, path: string, body?: unknown, on = app) =>
  on.request(`/api${path}`, { method, headers: { [ACCESS_HEADER]: viewer, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

beforeAll(async () => {
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
});
beforeEach(async () => {
  await db.execute(sql`delete from download_sources`);
});

describe("download sources", () => {
  it("keeps a key on the server: it never comes back, and isn't in the database as written", async () => {
    const created = await call("alice", "POST", "/sources", { name: "Work GitLab", url: "https://gitlab.example.com/team", key: { header: "PRIVATE-TOKEN", value: SECRET } });
    expect(created.status).toBe(201);
    const text = await created.text();
    expect(text).not.toContain(SECRET);
    expect(JSON.parse(text).source).toMatchObject({ name: "Work GitLab", url: "https://gitlab.example.com/team/", keyHeader: "PRIVATE-TOKEN", projects: [] });

    const listed = await (await call("alice", "GET", "/sources")).text();
    expect(listed).not.toContain(SECRET);
    expect(JSON.parse(listed)).toMatchObject({ keysAllowed: true, sources: [{ keyHeader: "PRIVATE-TOKEN" }] });

    const rows = await db.execute(sql`select encode(key_sealed, 'escape') as sealed from download_sources`);
    expect(JSON.stringify(rows)).not.toContain(SECRET);
  });

  it("hands a task its sources with the key opened, for every project or just its own", async () => {
    await call("alice", "POST", "/sources", { name: "Archives", url: "https://codeload.github.com/snds/" });
    await call("alice", "POST", "/sources", { name: "Client registry", url: "https://npm.client.example/", projects: ["client-portal"], key: { header: "Authorization", value: `Bearer ${SECRET}` } });

    const elsewhere = await store.forTask("alice", "warpcore");
    expect(elsewhere).toEqual([expect.objectContaining({ host: "codeload.github.com", pathPrefix: "/snds/", scheme: "https" })]);
    const there = await store.forTask("alice", "client-portal");
    expect(there).toHaveLength(2);
    expect(there[1]).toMatchObject({ host: "npm.client.example", pathPrefix: "/", credential: { header: "Authorization", value: `Bearer ${SECRET}` } });
    expect(await store.forTask("alice", null)).toHaveLength(1);
  });

  it("keeps each person's sources to themselves", async () => {
    const created = await (await call("alice", "POST", "/sources", { name: "Mine", url: "https://git.example.com/a/", key: { header: "Authorization", value: SECRET } })).json();
    const id = created.source.id as string;
    expect(await (await call("bob", "GET", "/sources")).json()).toMatchObject({ sources: [] });
    expect((await call("bob", "PATCH", `/sources/${id}`, { name: "Stolen" })).status).toBe(404);
    expect((await call("bob", "DELETE", `/sources/${id}`)).status).toBe(404);
    expect(await store.forTask("bob", null)).toEqual([]);
  });

  it("won't open a sealed key moved to another row or another person", async () => {
    await call("alice", "POST", "/sources", { name: "A", url: "https://git.example.com/a/", key: { header: "Authorization", value: SECRET } });
    await call("bob", "POST", "/sources", { name: "B", url: "https://git.example.com/b/", key: { header: "Authorization", value: "bobs" } });
    await db.execute(sql`update download_sources set key_sealed = (select key_sealed from download_sources where owner_sub = 'alice') where owner_sub = 'bob'`);
    expect(await store.forTask("bob", null)).toEqual([]);
    expect(() => sealer.open(sealer.seal("x", "alice\n1"), "bob\n1")).toThrow();
  });

  it("removes a key, and changes the rest", async () => {
    const created = await (await call("alice", "POST", "/sources", { name: "A", url: "https://git.example.com/a/", key: { header: "Authorization", value: SECRET } })).json();
    const id = created.source.id as string;
    const changed = await (await call("alice", "PATCH", `/sources/${id}`, { name: "Renamed", projects: ["one"], key: null })).json();
    expect(changed.source).toMatchObject({ name: "Renamed", projects: ["one"], keyHeader: null });
    expect((await store.forTask("alice", "one"))[0]?.credential).toBeUndefined();
    expect((await call("alice", "DELETE", `/sources/${id}`)).status).toBe(204);
    expect(await store.list("alice")).toEqual([]);
  });

  it("refuses what the gate couldn't match safely, and keys over http", async () => {
    for (const url of ["ftp://x.example.com/", "https://localhost/", "https://gateway/", "https://169.254.169.254/", "https://x.example.com/a?b=1", "https://u:p@x.example.com/", "https://x.example.com/a/../b"]) {
      expect((await call("alice", "POST", "/sources", { name: "x", url })).status, url).toBe(400);
    }
    expect((await call("alice", "POST", "/sources", { name: "x", url: "http://git.home.example/", key: { header: "Authorization", value: SECRET } })).status).toBe(400);
    const plain = await (await call("alice", "POST", "/sources", { name: "x", url: "http://git.home.example/" })).json();
    expect((await call("alice", "PATCH", `/sources/${plain.source.id}`, { key: { header: "Authorization", value: SECRET } })).status).toBe(400);
  });

  it("takes no keys when the server has nowhere safe to keep them", async () => {
    expect(await (await call("alice", "GET", "/sources", undefined, noKeysApp)).json()).toMatchObject({ keysAllowed: false });
    expect((await call("alice", "POST", "/sources", { name: "x", url: "https://git.example.com/", key: { header: "Authorization", value: SECRET } }, noKeysApp)).status).toBe(400);
    expect((await call("alice", "POST", "/sources", { name: "x", url: "https://git.example.com/" }, noKeysApp)).status).toBe(201);
  });

  it("needs a 32-byte key to seal anything", () => {
    expect(() => createSealer(randomBytes(16).toString("base64"))).toThrow("32 bytes");
  });
});
