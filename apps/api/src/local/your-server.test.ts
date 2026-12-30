import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { Hono } from "hono";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Profile } from "@warpcore/contracts";
import { ACCESS_HEADER, type AccessVariables } from "../access";
import { createApp } from "../app";
import { choiceRoutes } from "../choices/routes";
import { createChoiceStore } from "../choices/store";
import type { Db } from "../db/client";
import { appSettings } from "../db/schema";
import { makeDeviceKey, openWith, sealFor } from "../devices/envelope";
import { memoryProfiles, type ProfileStore } from "../profiles";
import { createProjectStore } from "../projects/store";
import { createChatCopies } from "../sessions/copies";
import { createSessionStore } from "../sessions/store";
import { createSealer } from "../sources/seal";
import { LOCAL_IDENTITY } from "./door";
import { createYourServer, joinProfiles, serverAddress } from "./your-server";

const HERE = LOCAL_IDENTITY.sub;
const URL_ = "https://warpcore.example.com";
const TOKEN = "ana.access.token";
const none = undefined as never;
let db: Db;

/** A Warpcore server with Cloudflare Access in front: the token comes in one header and reaches the API in another. */
function server() {
  const profiles = memoryProfiles();
  const at = { profiles, tokens: new Set([TOKEN]), up: true, agents: null as object | null, chats: async (_path: string, _init?: RequestInit): Promise<Response> => Response.json({ chats: [] }) };
  const ask = (async (input: string | URL | Request, init?: RequestInit) => {
    if (!at.up) throw new TypeError("fetch failed");
    const url = new URL(String(input));
    const token = new Headers(init?.headers).get("cf-access-token");
    if (url.pathname === "/build.json" || !token || !at.tokens.has(token)) return new Response(null, { status: 302, headers: { location: "https://team.cloudflareaccess.com/login" } });
    const sub = token === "other.token" ? "bo" : "ana";
    if (url.pathname === "/api/sync/agents") return at.agents ? Response.json(at.agents) : new Response(null, { status: 404 });
    if (url.pathname === "/api/sync/agents/ask") return new Response(String(init?.body));
    if (url.pathname.startsWith("/api/sync/")) return at.chats(url.pathname.slice("/api/sync".length) + url.search, init);
    if (url.pathname === "/api/projects") return Response.json({ projects: [] });
    if (url.pathname === "/api/me/profile") return Response.json({ profile: await profiles.put(sub, JSON.parse(String(init?.body)) as Profile) });
    return Response.json({ identity: { email: `${sub}@example.com`, sub }, profile: await profiles.get(sub) });
  }) as typeof fetch;
  return { profiles, tokens: at.tokens, at, ask };
}

/** The server's own pages, on a real app. */
const pages = (off = false) => createApp({ verify: async (token) => ({ email: "ana@example.com", sub: token }) }, none, none, none, none, none, none, none, none, none, none, none, none, none, none, none, none, none, none, none, none, none, none, none, off ? ({ server: { email: () => null } } as never) : null);

beforeAll(async () => {
  const client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
  db = drizzle(client) as unknown as Db;
}, 60_000);
beforeEach(async () => void (await db.delete(appSettings)));

const sealer = createSealer(randomBytes(32).toString("base64"));
const link = (there: ReturnType<typeof server>, profiles: ProfileStore, over = {}) => {
  const opened: string[] = [];
  const it = createYourServer({ db, profiles, projects: createProjectStore(db), chats: { copies: createChatCopies(db), store: createSessionStore(db), busy: () => false }, sealer, port: 47310, ask: there.ask, open: async (url) => void opened.push(url), ...over });
  return { ...it, opened };
};
/** The person's press of Connect, as the server's page does it. */
async function connect(it: ReturnType<typeof link>, token = TOKEN) {
  await it.signIn("warpcore.example.com");
  const ask = new URL(it.opened.at(-1)!);
  await it.finish(ask.searchParams.get("state")!, sealFor(ask.searchParams.get("key")!, ask.searchParams.get("state")!, token));
}

describe("the person's own server, from the desktop app", () => {
  it("knows who is connected there while the sign-in lasts, and asks them as the person", async () => {
    const there = server();
    there.at.agents = { names: ["Claude"], trains: false, aliases: [{ alias: "general", model: "m" }] };
    const it = link(there, memoryProfiles());
    expect(it.agents()).toBeNull();
    await connect(it);
    expect(it.agents()).toEqual(there.at.agents);
    const body = { alias: "general", messages: [{ role: "user" as const, content: "hi" }] };
    expect(await (await it.askAgent(body, AbortSignal.timeout(5_000))).json()).toEqual(body);
    there.tokens.clear();
    await expect(it.askAgent(body, AbortSignal.timeout(5_000))).rejects.toThrow();
    expect(it.status().state).toBe("expired");
    expect(it.agents()).toBeNull();
  });

  it("keeps the person's choices the same on both, and what was changed while apart", async () => {
    const [there, mine, theirs] = [server(), createChoiceStore(db), createChoiceStore(db)];
    const pages = choiceRoutes(theirs, null);
    const app = new Hono<{ Variables: AccessVariables }>()
      .use("*", async (c, next) => {
        c.set("identity", { email: "ana@example.com", sub: "ana" });
        await next();
      })
      .route("/choices", pages);
    const chats = there.at.chats;
    there.at.chats = async (path, init) => (path.startsWith("/choices") ? app.request(path, { method: init?.method, body: init?.body, headers: { "content-type": "application/json" } }) : chats(path, init));
    const page = { id: "page-0000001", name: "Mac", kind: "computer" as const };
    await theirs.join("ana", { id: "phone-000001", name: "iPhone", kind: "phone" }, {}, { "app/theme": "dark" });
    await mine.join(HERE, page, {}, { "app/theme": "light", "app/text-size": "large" });
    const it = link(there, memoryProfiles(), { choices: mine });
    await connect(it);
    await it.sync();
    const both = { "app/theme": "dark", "app/text-size": "large" };
    expect(await mine.choices(HERE)).toEqual(both);
    expect(await theirs.choices("ana")).toEqual(both);
    there.at.up = false;
    await mine.join(HERE, page, both, { ...both, "app/theme": "system" });
    await it.sync();
    await theirs.join("ana", { id: "phone-000001", name: "iPhone", kind: "phone" }, both, { ...both, "app/text-size": "small" });
    there.at.up = true;
    await it.sync();
    const now = { "app/theme": "system", "app/text-size": "small" };
    expect(await mine.choices(HERE)).toEqual(now);
    expect(await theirs.choices("ana")).toEqual(now);
    expect((await theirs.kept("ana")).devices.map((one) => one.id)).toContain(it.device());
  });

  it("does without them on a server from before it shared them", async () => {
    const it = link(server(), memoryProfiles());
    await connect(it);
    expect(it.status().state).toBe("on");
    expect(it.agents()).toBeNull();
  });

  it("signs in through the browser, and both show the same person", async () => {
    const there = server();
    await there.profiles.put("ana", { name: "Ana Ruiz", image: "data:image/png;base64,cGhvbmU=" });
    const here = memoryProfiles();
    await here.put(HERE, { name: "ana-mac" });
    const it = link(there, here);
    expect(it.status().state).toBe("off");
    const waiting = await it.signIn("warpcore.example.com");
    expect(waiting).toMatchObject({ state: "waiting", url: URL_ });
    expect(waiting.code).toMatch(/^[0-9A-F]{4}$/);
    await connect(it);
    expect(it.status()).toMatchObject({ state: "on", url: URL_, email: "ana@example.com", reached: true, failed: null });
    // First time, what the server has stands.
    expect(await here.get(HERE)).toEqual({ name: "Ana Ruiz", image: "data:image/png;base64,cGhvbmU=" });

    await here.put(HERE, { name: "Annie", image: "data:image/png;base64,cGhvbmU=" });
    await it.sync();
    expect((await there.profiles.get("ana")).name).toBe("Annie");
    await there.profiles.put("ana", { name: "Annie" });
    await it.sync();
    expect(await here.get(HERE)).toEqual({ name: "Annie" });
  });

  it("gives an empty server this computer's name and photo", async () => {
    const there = server();
    const here = memoryProfiles();
    await here.put(HERE, { name: "Ana", image: "data:image/png;base64,bWFj" });
    await connect(link(there, here));
    expect(await there.profiles.get("ana")).toEqual({ name: "Ana", image: "data:image/png;base64,bWFj" });
  });

  it("matches the chats after the browser has its answer, and goes on where it stopped", async () => {
    const there = server();
    const store = createSessionStore(db);
    const chat = await store.create(HERE, { title: "Tide tables", partition: "personal" });
    await store.append(HERE, chat.id, { role: "user", content: "When is high tide?" });
    let open = () => {};
    const held = new Promise<void>((go) => (open = go));
    const heads: { id: string }[] = [];
    there.at.chats = async (path, init) => {
      await held;
      if (init?.method !== "PUT") return Response.json({ chats: heads });
      heads.push({ ...JSON.parse(String(init.body)).chat, busy: false });
      return new Response(null, { status: 204 });
    };
    const it = link(there, memoryProfiles());
    await connect(it);
    expect(it.status().state).toBe("on");
    expect(heads).toEqual([]);
    open();
    await it.sync();
    expect(heads.map((head) => head.id)).toEqual([chat.id]);
    await it.sync();
    expect(heads.length).toBe(1);
    expect(it.status().reached).toBe(true);
    await store.remove(HERE, chat.id);
  });

  it("still matches the person with a server from before chats did", async () => {
    const there = server();
    there.at.chats = async () => Response.json({ error: { code: "not_found", message: "Not found." } }, { status: 404 });
    const here = memoryProfiles();
    const it = link(there, here);
    await connect(it);
    await here.put(HERE, { name: "Ana" });
    await it.sync();
    expect((await there.profiles.get("ana")).name).toBe("Ana");
    expect(it.status()).toMatchObject({ state: "on", reached: true });
  });

  it("says projects and chats didn't sync when the server did answer, and logs why without what was said", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const there = server();
    const it = link(there, memoryProfiles());
    await connect(it);
    there.at.chats = async () => Response.json({ error: "the words of a chat" }, { status: 500 });
    await it.sync();
    await it.sync();
    expect(it.status()).toMatchObject({ state: "on", reached: true, synced: false });
    expect(said.mock.calls).toEqual([["syncing projects and chats with your server failed: the server said 500 to /sync/chats"]]);
    // Restarting after an update isn't an answer.
    there.at.chats = async () => new Response(null, { status: 502 });
    await it.sync();
    expect(it.status().reached).toBe(false);
    there.at.chats = async () => Response.json({ chats: [] });
    await it.sync();
    expect(it.status()).toMatchObject({ reached: true, synced: true });
    said.mockRestore();
  });

  it("keeps working with the server out of reach, and catches up", async () => {
    const there = server();
    const here = memoryProfiles();
    const it = link(there, here);
    await connect(it);
    there.at.up = false;
    await here.put(HERE, { name: "Offline Ana" });
    await it.sync();
    expect(it.status()).toMatchObject({ state: "on", reached: false });
    there.at.up = true;
    await it.sync();
    expect(it.status().reached).toBe(true);
    expect((await there.profiles.get("ana")).name).toBe("Offline Ana");
  });

  it("asks for the sign-in again when it runs out, and loses no change made meanwhile", async () => {
    const there = server();
    const here = memoryProfiles();
    const it = link(there, here);
    await connect(it);
    there.tokens.clear();
    await here.put(HERE, { name: "Later" });
    await it.sync();
    expect(it.status()).toMatchObject({ state: "expired", email: "ana@example.com" });
    there.tokens.add("ana.second.token");
    await connect(it, "ana.second.token");
    expect(it.status().state).toBe("on");
    expect((await there.profiles.get("ana")).name).toBe("Later");
  });

  it("is still signed in at the next start, with the sign-in sealed where it's kept", async () => {
    const there = server();
    await connect(link(there, memoryProfiles()));
    expect(JSON.stringify(await db.select().from(appSettings))).not.toContain(TOKEN);
    const next = link(there, memoryProfiles());
    await next.start();
    await next.sync();
    expect(next.status().state).toBe("on");
    next.stop();
    // Without the key store the sign-in can't be read: it asks, and forgets nothing else.
    const locked = link(there, memoryProfiles(), { sealer: null });
    await locked.start();
    expect(locked.status()).toMatchObject({ state: "expired", url: URL_ });
    locked.stop();
    expect((await locked.signOut()).state).toBe("off");
    expect(await db.select().from(appSettings)).toEqual([]);
  });

  it("takes a sign-in only once, only for its own ask, and only in time", async () => {
    const there = server();
    let time = 0;
    const it = link(there, memoryProfiles(), { now: () => time });
    await it.signIn("warpcore.example.com");
    const { state, key } = Object.fromEntries(new URL(it.opened[0]!).searchParams) as { state: string; key: string };
    await expect(it.finish("x".repeat(43), sealFor(key, state, TOKEN))).rejects.toThrow();
    expect(it.status().state).toBe("waiting");
    await it.finish(state, sealFor(key, state, TOKEN));
    await expect(it.finish(state, sealFor(key, state, TOKEN))).rejects.toThrow();
    await it.signIn("warpcore.example.com");
    time = 11 * 60_000;
    expect(it.status()).toMatchObject({ state: "on", failed: "sign-in" });
  });

  it("says when the address isn't one, isn't there, or isn't Warpcore", async () => {
    const there = server();
    const it = link(there, memoryProfiles());
    expect((await it.signIn("not an address")).failed).toBe("address");
    there.at.up = false;
    expect((await it.signIn("warpcore.example.com")).failed).toBe("unreachable");
    expect((await link(there, memoryProfiles(), { ask: async () => new Response("<html>") }).signIn("example.com")).failed).toBe("not-warpcore");
    expect(it.opened).toEqual([]);
  });

  it("never sends a sign-in over plain http outside the home", () => {
    expect(serverAddress("warpcore.example.com/chats?x=1")).toBe("https://warpcore.example.com");
    expect(serverAddress("192.168.1.20:8080")).toBe("http://192.168.1.20:8080");
    expect(serverAddress("tower.local:8080")).toBe("http://tower.local:8080");
    for (const bad of ["http://warpcore.example.com", "https://a:b@example.com", "file:///etc/passwd", "", "javascript:alert(1)"]) expect(serverAddress(bad), bad).toBeNull();
  });

  it("joins each field by who changed it", () => {
    expect(joinProfiles({ name: "A", image: "i" }, { name: "B", image: "i" }, { name: "A", image: "j" })).toEqual({ name: "B", image: "j" });
    expect(joinProfiles({ name: "A" }, { name: "B" }, { name: "C" })).toEqual({ name: "C" });
    expect(joinProfiles({ name: "A", image: "i" }, { name: "A" }, { name: "A", image: "i" })).toEqual({ name: "A" });
  });
});

describe("the server's page that connects a computer", () => {
  const key = makeDeviceKey();
  const state = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({ state, key: key.publicKey, port: "47310", name: "<b>Mac</b>" });
  const signedIn = { [ACCESS_HEADER]: TOKEN };
  const press = (headers: Record<string, string>, fields: Record<string, string> = {}) =>
    pages().request("/api/connect", { method: "POST", headers: { ...signedIn, ...headers }, body: new URLSearchParams({ state, key: key.publicKey, port: "47310", ...fields }) });

  it("asks first, says who and which computer, and can't be framed or run a script", async () => {
    const res = await pages().request(`/api/connect?${query}`, { headers: signedIn });
    const text = await res.text();
    expect(text).toContain("ana@example.com");
    expect(text).toContain("&lt;b&gt;Mac");
    expect(text).not.toContain(TOKEN);
    expect(res.headers.get("content-security-policy")).toMatch(/default-src 'none'.*frame-ancestors 'none'/);
  });

  it("sends the sign-in to this computer only, closed to all but the app that asked", async () => {
    const res = await press({ "sec-fetch-site": "same-origin" });
    expect(res.status).toBe(303);
    const to = new URL(res.headers.get("location")!);
    expect(to.origin + to.pathname).toBe("http://127.0.0.1:47310/signed-in/server");
    expect(to.href).not.toContain(TOKEN);
    const sealed = to.searchParams.get("sealed")!;
    expect(openWith(key, state, sealed)).toBe(TOKEN);
    expect(() => openWith(makeDeviceKey(), state, sealed)).toThrow();
    expect(() => openWith(key, "another", sealed)).toThrow();
  });

  it("does nothing for another site's form, or a port or key that isn't one", async () => {
    expect((await press({ "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await press({})).status).toBe(403);
    expect((await press({ "sec-fetch-site": "same-origin" }, { port: "80" })).status).toBe(400);
    expect((await press({ "sec-fetch-site": "same-origin" }, { port: "47310@evil.example" })).status).toBe(400);
    expect((await press({ "sec-fetch-site": "same-origin" }, { key: "short" })).status).toBe(400);
  });

  it("isn't there in the desktop app's own server, whose key it would give away", async () => {
    expect((await pages(true).request(`/api/connect?${query}`, { headers: signedIn })).status).toBe(404);
  });
});
