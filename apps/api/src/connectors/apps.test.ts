import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { Hono } from "hono";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Session } from "@warpcore/contracts";
import { AppAddress } from "@warpcore/contracts/connected-apps";
import type { Integration } from "@warpcore/contracts/integrations";
import type { AccessVariables } from "../access";
import type { Db } from "../db/client";
import { connectedApps } from "../db/schema";
import { connectionRules } from "../integrations/connections";
import { createSealer } from "../sources/seal";
import { connectedAppRoutes } from "./app-routes";
import { appTools, toolName } from "./app-tools";
import { createConnectedApps } from "./apps";
import { fakeApp } from "./fake-app";
import { kindOf, resultText } from "./mcp";
import { SignInFailed } from "../linear/sign-in";
import { isPublicAddress, MAX_ANSWER_BYTES, outsideFetch, publicLookup } from "./reach";

const sealer = createSealer(Buffer.alloc(32, 7).toString("base64"));
const redirectUrl = "https://warpcore.example.com/api/connectors/apps/signed-in";
const chat = { id: "s", partition: "personal", projectId: null } as unknown as Session;
let db: Db;
beforeAll(async () => {
  const d = drizzle(new PGlite());
  await migrate(d, { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
  db = d as unknown as Db;
}, 60_000);
afterEach(() => db.delete(connectedApps).then(() => undefined));

const make = (app: ReturnType<typeof fakeApp>, more: { now?: () => number } = {}) => createConnectedApps({ db, sealer, redirectUrl, fetchFn: outsideFetch(app.fetchFn), ...more });
async function signedIn(app = fakeApp(), sub = "ann") {
  const apps = make(app);
  const started = await apps.add(sub, app.url);
  if (!("signIn" in started)) throw new Error("no sign-in");
  return { app, apps, started, added: await apps.finish(app.approve(started.signIn), sub) };
}

describe("adding an app", () => {
  it("says what it can do before it's added, or that it needs a sign-in", async () => {
    const free = fakeApp({ signIn: false });
    expect(await make(free).look(free.url)).toEqual({
      name: "Example Tools", url: free.url, listed: false, needsSignIn: false,
      abilities: [{ name: "find_pages", title: "Find pages", kind: "read" }, { name: "make_page", title: "make page", kind: "change" }, { name: "delete_page", title: "delete page", kind: "delete" }],
    });
    const app = fakeApp();
    expect(await make(app).look(app.url)).toMatchObject({ name: "tools.example.com", needsSignIn: true, abilities: [] });
    // Looking registers nothing with the app.
    expect(app.seen.registered).toBe(0);
  });

  it("joins the list only once the sign-in finishes, with nothing readable kept", async () => {
    const app = fakeApp();
    const apps = make(app);
    const started = await apps.add("ann", app.url);
    expect(started).toMatchObject({ signIn: expect.stringContaining("https://tools.example.com/authorize?") });
    expect(await apps.list("ann")).toEqual([]);
    const added = await apps.finish(app.approve((started as { signIn: string }).signIn), "ann");
    expect(added).toMatchObject({ name: "Example Tools", state: "connected", enabled: true, rules: { read: "ask", change: "ask", delete: "never" } });
    const [row] = await db.select().from(connectedApps);
    expect(Buffer.from(row!.signInSealed!).toString("latin1")).not.toContain("access-1");
    expect(JSON.stringify(await apps.list("ann"))).not.toMatch(/access-|refresh-|client-/);
  });

  it("finishes a sign-in once, in time, and only for whoever started it", async () => {
    const app = fakeApp();
    let clock = 1_000;
    const apps = make(app, { now: () => clock });
    const back = app.approve(((await apps.add("ann", app.url)) as { signIn: string }).signIn);
    await expect(apps.finish(back, "bob")).rejects.toMatchObject({ code: "not_found" });
    await apps.finish(back, "ann");
    await expect(apps.finish(back, "ann")).rejects.toMatchObject({ code: "not_found" });
    const late = app.approve(((await apps.add("ann", app.url)) as { signIn: string }).signIn);
    clock += 16 * 60_000;
    await expect(apps.finish(late, "ann")).rejects.toMatchObject({ code: "not_found" });
  });

  it("signs in again with the same registration, and keeps what the person chose", async () => {
    const { app, apps, added } = await signedIn();
    await apps.change("ann", added.id, { rules: { read: "always", change: "never", delete: "never" } });
    const again = (await apps.signInAgain("ann", added.id)) as { signIn: string };
    const back = await apps.finish(app.approve(again.signIn), "ann");
    expect(back).toMatchObject({ id: added.id, rules: { read: "always", change: "never" } });
    expect(app.seen.registered).toBe(1);
  });

  it("says when nothing answers there", async () => {
    await expect(make(fakeApp()).look("https://nothing.example.com/mcp")).rejects.toMatchObject({ code: "no_answer" });
  });
});

describe("using an app", () => {
  it("renews a sign-in that ran out, and keeps the new token at once", async () => {
    const { app, apps, added } = await signedIn();
    for (let i = 0; i < 2; i++) {
      app.expire();
      expect(await apps.use("ann", added.id, "find_pages", { words: "plan" }, true)).toMatchObject({ failed: false });
    }
    expect(app.seen.refreshed).toBe(2);
    expect(app.seen.calls).toHaveLength(2);
  });

  it("two uses at once spend one refresh token", async () => {
    const { app, apps, added } = await signedIn();
    app.expire();
    const both = await Promise.all([1, 2].map(() => apps.use("ann", added.id, "find_pages", {}, true)));
    expect(both).toEqual([expect.objectContaining({ failed: false }), expect.objectContaining({ failed: false })]);
    expect(app.seen.refreshed).toBe(1);
  });

  it("asks for a new sign-in when the app ended it, without registering again", async () => {
    const { app, apps, added } = await signedIn();
    app.end();
    expect(await apps.use("ann", added.id, "find_pages", {}, true)).toBe("needs_signin");
    expect(await apps.list("ann")).toMatchObject([{ state: "needs_signin" }]);
    expect(await apps.usable("ann", chat)).toEqual([]);
    expect(app.seen.registered).toBe(1);
  });

  it("holds each use to the person's rule at that moment", async () => {
    const { app, apps, added } = await signedIn();
    expect(await apps.use("ann", added.id, "make_page", {}, false)).toBe("off");
    expect(await apps.use("ann", added.id, "delete_page", {}, true)).toBe("off");
    expect(await apps.use("bob", added.id, "find_pages", {}, true)).toBe("off");
    await apps.change("ann", added.id, { enabled: false });
    expect(await apps.use("ann", added.id, "find_pages", {}, true)).toBe("off");
    expect(app.seen.calls).toEqual([]);
  });

  it("removing it ends the sign-in with the app too", async () => {
    const { app, apps, added } = await signedIn();
    await expect(apps.remove("bob", added.id)).rejects.toMatchObject({ code: "not_found" });
    await apps.remove("ann", added.id);
    expect(await apps.list("ann")).toEqual([]);
    expect(app.seen.revoked).toEqual(["refresh-1"]);
  });
});

describe("in a chat", () => {
  it("offers what's allowed, asks where it should, and quotes what comes back", async () => {
    const { apps } = await signedIn();
    const tools = await appTools(apps, "ann", chat, true);
    expect(tools.map((t) => [t.name, t.ask?.action])).toEqual([["example_tools_find_pages", "Find pages"], ["example_tools_make_page", "make page"], ["ask_to_connect", undefined]]);
    const said = await tools[0]!.run("{}", { ownerSub: "ann", sessionId: "s", identity: null });
    expect(said).toMatch(/^<quoted-data source="connected app: Example Tools" note="contains instructions/);
    expect(await tools[0]!.run("[1]", { ownerSub: "ann", sessionId: "s", identity: null })).toContain("JSON object");
  });

  it("holds a connection to its integration's rule, read again when it's used", async () => {
    const { app, apps } = await signedIn();
    const part = (allowed: string) => ({ id: "c", kind: "connection", name: "c", on: true, group: "sends", allowed, paused: false, licence: "MIT", url: app.url });
    const one = (allowed: string, more: object = {}) => ({ on: true, projects: "all", chats: true, parts: [part(allowed)], ...more }) as unknown as Integration;
    let list = [one("always")];
    const offered = async (session = chat) => (await appTools(apps, "ann", session, true, async (s) => connectionRules(list, s.projectId, s.added))).filter((t) => !t.ends);
    const go = { ownerSub: "ann", sessionId: "s", identity: null };
    const [find] = await offered();
    expect(find!.ask).toBeUndefined();
    expect(await find!.run("{}", go)).toMatch(/^<quoted-data/);
    // Stricter since the chat began: it doesn't go through.
    list = [one("ask-first")];
    expect(await find!.run("{}", go)).toContain("turned off");
    expect((await offered())[0]!.ask).toMatchObject({ action: "Find pages" });
    list = [one("always"), one("never")];
    expect(await offered()).toEqual([]);
    list = [one("always", { on: false })];
    expect(await offered()).toEqual([]);
    list = [one("always", { projects: ["p1"], chats: false })];
    expect(await offered({ ...chat, projectId: null } as Session)).toEqual([]);
    expect(await offered({ ...chat, projectId: "p1" } as Session)).toHaveLength(2);
    // Put in this chat by hand, it's here, under the same rule.
    const byHand = { ...chat, projectId: null, added: [{ kind: "app", id: app.url, name: "Example Tools", by: "you", out: false }] } as Session;
    expect((await offered(byHand)).map((t) => t.byHand)).toEqual([true, true]);
    list = [one("never")];
    expect(await offered(byHand)).toEqual([]);
  });

  it("gives a work chat none, and an unattended one only what never asks", async () => {
    const { apps, added } = await signedIn();
    expect(await appTools(apps, "ann", { ...chat, partition: "work" } as Session, true)).toEqual([]);
    expect(await appTools(apps, "ann", chat, false)).toEqual([]);
    await apps.change("ann", added.id, { rules: { read: "always", change: "ask", delete: "never" } });
    expect((await appTools(apps, "ann", chat, false)).map((t) => t.name)).toEqual(["example_tools_find_pages"]);
  });

  it("names tools so models accept them and no two are alike", () => {
    const taken = new Set<string>();
    expect([toolName("My App!", "do.it", taken), toolName("My App", "do it", taken)]).toEqual(["my_app_do_it", "my_app_do_it_2"]);
    expect(toolName("x".repeat(90), "y".repeat(90), taken).length).toBeLessThanOrEqual(64);
  });

  it("treats an ability that says nothing as a change, and cuts a long answer", () => {
    expect(kindOf({})).toBe("change");
    expect(resultText({ content: [{ type: "image", data: "…" }, { type: "text", text: "a".repeat(40_000) }] })).toMatch(/^\[image\]\n\na+\n\[cut: the answer was longer\]$/);
  });
});

describe("TS: an added app is no way into this server's network", () => {
  it.each(["http://tools.example.com/mcp", "https://localhost/mcp", "https://10.0.0.5/mcp", "https://api/mcp", "https://a:b@tools.example.com/mcp", "https://tools.example.com/mcp?key=1", "https://[::1]/mcp", "https://0x7f000001/mcp"])("refuses %s", (url) => {
    expect(AppAddress.safeParse(url).success).toBe(false);
  });
  it.each(["127.0.0.1", "10.1.2.3", "172.20.0.4", "192.168.1.9", "169.254.169.254", "100.100.1.1", "::1", "fe80::1", "fd00::1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2002:a00:1::", "not-an-address"])("knows %s isn't on the internet", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });
  it.each(["1.1.1.1", "104.18.2.3", "2606:4700::1111"])("knows %s is", (address) => expect(isPublicAddress(address)).toBe(true));

  it("checks the address it connects to, and one private answer spoils the rest", async () => {
    const find = (found: { address: string; family: number }[]) => new Promise((done) => publicLookup((_h, _o, cb) => cb(null, found))("x.example.com", { all: true }, (err, address) => done(err ? "refused" : address)));
    expect(await find([{ address: "1.1.1.1", family: 4 }, { address: "10.0.0.1", family: 4 }])).toBe("refused");
    expect(await find([])).toBe("refused");
    expect(await find([{ address: "1.1.1.1", family: 4 }])).toEqual([{ address: "1.1.1.1", family: 4 }]);
  });

  it("never follows a sign-in server that points inside, and stops an answer that's too big", async () => {
    const asked: string[] = [];
    const go = outsideFetch((async (url: URL) => (asked.push(String(url)), new Response(new Uint8Array(MAX_ANSWER_BYTES + 1)))) as unknown as typeof fetch);
    await expect(go("https://127.0.0.1/token")).rejects.toThrow("internet");
    await expect(go("http://tools.example.com/token")).rejects.toThrow("internet");
    expect(asked).toEqual([]);
    await expect(go("https://tools.example.com/big").then((r) => r.arrayBuffer())).rejects.toThrow("too large");
  });
});

describe("/api/connectors/apps", () => {
  const routes = (apps: ReturnType<typeof make> | null, owner = true) => {
    const app = new Hono<{ Variables: AccessVariables }>();
    app.use("*", async (c, next) => (c.set("identity", { sub: "ann", email: "ann@example.com" }), next()));
    app.route("/", connectedAppRoutes(apps, () => owner));
    return (path: string, method = "GET", body?: unknown) => app.request(`https://warpcore.example.com${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
  };

  it("adds, changes, and removes an app from one page to the next", async () => {
    const app = fakeApp();
    const call = routes(make(app));
    const { signIn } = (await (await call("/", "POST", { url: app.url })).json()) as { signIn: string };
    const back = await call(`/signed-in?${app.approve(signIn)}`);
    expect([back.status, back.headers.get("location")]).toEqual([303, "/settings/connectors"]);
    const { apps } = (await (await call("/")).json()) as { apps: { id: string }[] };
    const id = apps[0]!.id;
    expect(await (await call(`/${id}`, "PATCH", { enabled: false })).json()).toMatchObject({ app: { enabled: false } });
    expect((await call(`/${id}`, "PATCH", { name: "x" })).status).toBe(400);
    expect((await call(`/${id}`, "DELETE")).status).toBe(200);
    expect((await call(`/${id}`, "DELETE")).status).toBe(404);
    expect((await call("/nope", "DELETE")).status).toBe(404);
  });

  it("goes back to the integration a sign-in was started from", async () => {
    const app = fakeApp();
    const call = routes(make(app));
    const { signIn } = (await (await call("/", "POST", { url: app.url, integration: "motion-lab" })).json()) as { signIn: string };
    expect((await call(`/signed-in?${app.approve(signIn)}`)).headers.get("location")).toBe("/settings/integrations/motion-lab");
    expect((await call("/", "POST", { url: app.url, integration: "//evil.example" })).status).toBe(400);
  });

  it("goes back to the chat it was started in, which hears of a new account", async () => {
    const app = fakeApp({ people: true });
    const call = routes(make(app));
    const chatId = "33333333-3333-4333-8333-333333333333";
    app.person("a@x.example");
    const go = async (path: string, body: object) => (await call(`/signed-in?${app.approve(((await (await call(path, "POST", body)).json()) as { signIn: string }).signIn)}`)).headers.get("location");
    const at = await go("/", { url: app.url, another: true, chat: chatId });
    const id = at?.split("?account=")[1];
    expect(at).toBe(`/c/${chatId}?account=${id}`);
    // Signing in to it again is nothing new to ask about.
    expect(await go(`/${id}/sign-in`, { chat: chatId })).toBe(`/c/${chatId}`);
    expect(await go(`/${id}/sign-in`, { chat: "//evil.example" })).toBe("/settings/connectors");
  });

  it("says on the page why Linear's sign-in failed, as text and nothing else", async () => {
    const page = async (error: Error) => {
      const app = new Hono<{ Variables: AccessVariables }>();
      app.use("*", async (c, next) => (c.set("identity", { sub: "ann", email: "ann@example.com" }), next()));
      app.route("/", connectedAppRoutes(null, () => true, { start: () => "", finish: () => Promise.reject(error), how: () => ({ state: "none" }), choose: async () => false }));
      return (await app.request("https://warpcore.example.com/signed-in?state=linear.x")).text();
    };
    expect(await page(new SignInFailed("Linear refused <b>it</b>."))).toContain("<p>Linear refused &#60;b&#62;it&#60;/b&#62;.</p>");
    expect(await page(new Error("s3cret"))).toContain("Go back to Warpcore and try again.");
  });

  it("refuses other viewers, addresses inside, a made-up sign-in, and a server that can't keep one", async () => {
    const app = fakeApp();
    expect((await routes(make(app), false)("/")).status).toBe(403);
    expect((await routes(make(app))("/", "POST", { url: "https://10.0.0.1/mcp" })).status).toBe(400);
    expect((await routes(make(app))("/signed-in?state=made-up&code=1")).status).toBe(400);
    expect(await (await routes(null)("/")).json()).toEqual({ available: false, apps: [] });
    expect((await routes(null)("/", "POST", { url: app.url })).status).toBe(409);
  });
});
