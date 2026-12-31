import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Session } from "@warpcore/contracts";
import { appKey, ChooseAccountRequest } from "@warpcore/contracts/connected-apps";
import { CONNECT_TOOL, questionIn } from "@warpcore/contracts/question";
import type { Db } from "../db/client";
import { accountChoices, connectedApps } from "../db/schema";
import { createSealer } from "../sources/seal";
import { SEE_ACCOUNTS_TOOL, USE_ACCOUNT_TOOL } from "./account-tools";
import { appTools } from "./app-tools";
import { createConnectedApps } from "./apps";
import { pick } from "./pick";
import { outsideFetch } from "./reach";
import { whoIn, whoTool } from "./who";
import { fakeApp } from "./fake-app";

const [P1, P2, CHAT] = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"];
const chat = (projectId: string | null = null) => ({ id: CHAT, partition: "personal", projectId }) as unknown as Session;
const go = { ownerSub: "ann", sessionId: CHAT!, identity: null };
let db: Db;
beforeAll(async () => {
  const d = drizzle(new PGlite());
  await migrate(d, { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
  db = d as unknown as Db;
}, 60_000);
beforeEach(async () => {
  await db.delete(accountChoices);
  await db.delete(connectedApps);
});

/** The app, with somebody signed in on its side. Changing `who` is what picking another account in the browser does. */
function setup() {
  const app = fakeApp({ people: true });
  const apps = createConnectedApps({ db, sealer: createSealer(Buffer.alloc(32, 7).toString("base64")), redirectUrl: "https://warpcore.example.com/back", fetchFn: outsideFetch(app.fetchFn) });
  const signIn = async (who: string, more: Parameters<typeof apps.add>[4] = { another: true }) => {
    app.person(who);
    const started = await apps.add("ann", app.url, { read: "always", change: "ask", delete: "never" }, undefined, more);
    const kept = await apps.finish(app.approve((started as { signIn: string }).signIn), "ann");
    // The person says who uses a new one.
    return more.another && !more.project && kept.addedAt === kept.changedAt ? apps.change("ann", kept.id, { usedBy: "agents" }) : kept;
  };
  return { app, apps, signIn };
}
const using = async (apps: ReturnType<typeof setup>["apps"], projectId: string | null = null) => (await apps.here("ann", chat(projectId)))[0]!;

describe("several accounts of one app", () => {
  it("keeps each with its own sign-in, named by what the app says", async () => {
    const { app, apps, signIn } = setup();
    const [home, work] = [await signIn("ann@home.example"), await signIn("ann@work.example")];
    expect((await apps.list("ann")).map((it) => it.account)).toEqual(["ann@home.example", "ann@work.example"]);
    await apps.use("ann", home.id, "find_pages", {}, true);
    await apps.use("ann", work.id, "find_pages", {}, true);
    expect(app.seen.calls.filter((it) => it.name === "find_pages").map((it) => it.by)).toEqual(["ann@home.example", "ann@work.example"]);
    // The app lists Warpcore once.
    expect(app.seen.registered).toBe(1);
  });

  it("keeps one more account for the person until they say who uses it", async () => {
    const { app, apps, signIn } = setup();
    await signIn("a@x.example");
    app.person("b@x.example");
    const started = (await apps.add("ann", app.url, undefined, undefined, { another: true })) as { signIn: string };
    expect(await apps.finish(app.approve(started.signIn), "ann")).toMatchObject({ usedBy: "you" });
    expect((await using(apps)).free.map((it) => it.account)).toEqual(["a@x.example"]);
  });

  it("shares one switch and one set of rules", async () => {
    const { apps, signIn } = setup();
    const [a] = [await signIn("a@x.example"), await signIn("b@x.example")];
    await apps.change("ann", a.id, { enabled: false, rules: { read: "ask", change: "never", delete: "never" }, account: "Home" });
    expect((await apps.list("ann")).map((it) => [it.account, it.enabled, it.rules.read])).toEqual([["Home", false, "ask"], ["b@x.example", false, "ask"]]);
  });

  it("adds nothing when the browser signed in the same account again", async () => {
    const { apps, signIn } = setup();
    const first = await signIn("ann@home.example");
    await apps.change("ann", first.id, { account: "Home" });
    expect(await signIn("ann@home.example")).toMatchObject({ id: first.id, account: "Home" });
    expect(await apps.list("ann")).toHaveLength(1);
  });

  it("never puts another person's sign-in under an account's name", async () => {
    const { app, apps, signIn } = setup();
    const first = await signIn("ann@home.example");
    app.person("ann@work.example");
    const again = (await apps.signInAgain("ann", first.id)) as { signIn: string };
    expect((await apps.finish(app.approve(again.signIn), "ann")).id).not.toBe(first.id);
    expect((await apps.list("ann")).map((it) => it.account)).toEqual(["ann@home.example", "ann@work.example"]);
  });

  it("without `another`, signs in to the one that's there", async () => {
    const { apps, signIn } = setup();
    const first = await signIn("ann@home.example");
    expect((await signIn("ann@home.example", {})).id).toBe(first.id);
    expect(await apps.list("ann")).toHaveLength(1);
  });
});

describe("which account a chat uses", () => {
  it("is the chat's own pick, then its project's, then the default, then the agents' first", async () => {
    const { app, apps, signIn } = setup();
    const [a, b, c] = [await signIn("a@x.example"), await signIn("b@x.example"), await signIn("c@x.example")];
    const choose = (place: Parameters<typeof apps.choose>[1]["place"], account?: string | null) => apps.choose("ann", { place, app: app.url, account });
    expect((await using(apps, P1)).account?.id).toBe(a.id);
    await choose({ in: "default" }, b.id);
    expect((await using(apps, P1)).account?.id).toBe(b.id);
    await choose({ in: "project", id: P1! }, c.id);
    expect((await using(apps, P1)).account?.id).toBe(c.id);
    expect((await using(apps, P2)).account?.id).toBe(b.id);
    await choose({ in: "chat", id: CHAT! }, a.id);
    expect((await using(apps, P1)).account?.id).toBe(a.id);
    await choose({ in: "chat", id: CHAT! });
    expect((await using(apps, P1)).account?.id).toBe(c.id);
    // Removed: the project that picked it has none, and never goes on as somebody else.
    await apps.remove("ann", c.id);
    expect(await using(apps, P1)).toMatchObject({ off: true, account: null });
    expect((await using(apps, P2)).account?.id).toBe(b.id);
  });

  it("is none where the project leaves the app out, even if the chat had picked one", async () => {
    const { app, apps, signIn } = setup();
    const a = await signIn("a@x.example");
    await apps.choose("ann", { place: { in: "chat", id: CHAT! }, app: app.url, account: a.id });
    await apps.choose("ann", { place: { in: "project", id: P1! }, app: app.url, account: null });
    expect(await using(apps, P1)).toMatchObject({ off: true, account: null });
    // Its abilities are gone. All a chat can do is ask to use it here.
    expect((await appTools(apps, "ann", chat(P1), true)).map((t) => t.name)).toEqual([CONNECT_TOOL]);
    expect(await using(apps, P2)).toMatchObject({ off: false });
  });

  it("stays in the project it was added for, and nowhere else", async () => {
    const { app, apps, signIn } = setup();
    const [a, b] = [await signIn("a@x.example"), await signIn("b@x.example", { another: true, project: P1! })];
    // Nothing moves to it before the person says so.
    expect((await using(apps, P1)).account?.id).toBe(a.id);
    await apps.choose("ann", { place: { in: "project", id: P1! }, app: app.url, account: b.id });
    expect((await using(apps, P1)).account?.id).toBe(b.id);
    const elsewhere = await using(apps, P2);
    expect([elsewhere.account?.id, elsewhere.free.map((it) => it.id)]).toEqual([a.id, [a.id]]);
  });

  it("stays the signed-out one, rather than somebody else", async () => {
    const { app, apps, signIn } = setup();
    const [a] = [await signIn("a@x.example"), await signIn("b@x.example")];
    app.end("a@x.example");
    await apps.use("ann", a.id, "find_pages", {}, true);
    expect((await using(apps)).account).toMatchObject({ id: a.id, state: "needs_signin" });
    const find = (await appTools(apps, "ann", chat(), true)).find((t) => t.name.endsWith("find_pages"))!;
    app.seen.calls.length = 0;
    expect(await find.run("{}", go)).toContain("needs a new sign-in");
    expect(app.seen.calls).toEqual([]);
  });

  it("only takes accounts of that app, and the person's own", async () => {
    const { app, apps, signIn } = setup();
    const a = await signIn("a@x.example");
    await expect(apps.choose("bob", { place: { in: "default" }, app: app.url, account: a.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(apps.choose("ann", { place: { in: "default" }, app: "https://other.example.com/mcp", account: a.id })).rejects.toMatchObject({ code: "not_found" });
    expect(ChooseAccountRequest.safeParse({ place: { in: "chat", id: CHAT }, app: app.url, account: null }).success).toBe(false);
  });
});

describe("the agent picks", () => {
  const tools = async (apps: ReturnType<typeof setup>["apps"], attended = true, projectId: string | null = null) => {
    const all = await appTools(apps, "ann", chat(projectId), attended);
    return { all, see: all.find((t) => t.name === SEE_ACCOUNTS_TOOL), use: all.find((t) => t.name === USE_ACCOUNT_TOOL) };
  };

  it("has nothing to pick with one account", async () => {
    const { apps, signIn } = setup();
    await signIn("a@x.example");
    expect(await tools(apps)).toMatchObject({ see: undefined, use: undefined });
  });

  it("sees the accounts, and the next ability goes to the one it turned to", async () => {
    const { app, apps, signIn } = setup();
    const [, b] = [await signIn("a@x.example"), await signIn("b@x.example")];
    const { all, see, use } = await tools(apps);
    expect(JSON.parse(await see!.run("{}", go)).apps[0].accounts).toMatchObject([{ name: "a@x.example", in_use: true }, { name: "b@x.example" }]);
    expect(await use!.askFor!(JSON.stringify({ account: b.id }))).toBeNull();
    expect(JSON.parse(await use!.run(JSON.stringify({ account: b.id }), go))).toMatchObject({ now_uses: "b@x.example" });
    app.seen.calls.length = 0;
    await all.find((t) => t.name.endsWith("find_pages"))!.run("{}", go);
    expect(app.seen.calls.map((it) => it.by)).toEqual(["b@x.example"]);
  });

  it("asks before it uses the person's own account, or a work one", async () => {
    const { apps, signIn } = setup();
    const [, mine, work] = [await signIn("a@x.example"), await signIn("me@x.example"), await signIn("w@x.example")];
    await apps.change("ann", mine.id, { usedBy: "you" });
    await apps.change("ann", work.id, { kind: "work" });
    const { use } = await tools(apps);
    for (const [it, name] of [[mine, "me@x.example"], [work, "w@x.example"]] as const) {
      const args = JSON.stringify({ account: it.id });
      // Never without the yes: not by skipping the question, and not with nobody there.
      expect(await use!.run(args, go)).toContain("needs the person's yes");
      const alone = (await tools(apps, false)).use!;
      expect(await alone.askFor!(args)).toBeNull();
      expect(await alone.run(args, go)).toContain("needs the person's yes");
      expect((await using(apps)).account?.account).toBe("a@x.example");
      expect(await use!.askFor!(args)).toMatchObject({ action: `Use ${name} in this chat` });
    }
    expect(await use!.run(JSON.stringify({ account: mine.id }), go)).toContain("me@x.example");
    expect((await using(apps)).account?.id).toBe(mine.id);
  });

  it("uses the person's own account by itself nowhere, even when it's the only one", async () => {
    const { apps, signIn } = setup();
    const mine = await signIn("me@x.example");
    await apps.change("ann", mine.id, { usedBy: "you" });
    expect(await using(apps)).toMatchObject({ account: null, free: [], ask: [{ id: mine.id }] });
    expect((await tools(apps)).all.map((t) => t.name)).toEqual([SEE_ACCOUNTS_TOOL, USE_ACCOUNT_TOOL, CONNECT_TOOL]);
  });

  it("asks for everything missing at once, by what's on the person's own list", async () => {
    const { app, apps, signIn } = setup();
    const a = await signIn("a@x.example");
    const ask = (await tools(apps)).all.find((t) => t.name === CONNECT_TOOL)!;
    const key = appKey(app.url);
    const args = JSON.stringify({ needs: [{ app: key, account: a.id, why: "It's signed out" }, { app: "notion", why: "The plan is there" }, { app: "evil", why: "x" }, { app: "notion", why: "Again" }, { app: "sentry" }] });
    expect(ask.keepCall!(args)).toBe(true);
    const question = questionIn([{ id: "1", name: CONNECT_TOOL, arguments: ask.keepAs!(args) }])!;
    expect(question.question).toBe("Two connections are missing for this");
    expect(question.connect!.needs).toMatchObject([{ app: app.url, account: { id: a.id, name: "a@x.example" } }, { name: "Notion", had: [] }]);
    expect(ask.keepCall!(JSON.stringify({ needs: [{ app: "evil", why: "x" }] }))).toBe(false);
    expect(await ask.run("{", go)).toContain('"shown":false');
    // One the person turned off isn't asked for.
    await apps.change("ann", a.id, { enabled: false });
    expect((await tools(apps)).all.find((t) => t.name === CONNECT_TOOL)!.keepCall!(JSON.stringify({ needs: [{ app: key, why: "x" }] }))).toBe(false);
    // With nobody there, there's nobody to ask.
    expect((await tools(apps, false)).all.some((t) => t.name === CONNECT_TOOL)).toBe(false);
  });

  it("asks only to use an app here when the project leaves it out", async () => {
    const { app, apps, signIn } = setup();
    await signIn("a@x.example");
    await apps.choose("ann", { place: { in: "project", id: P1! }, app: app.url, account: null });
    const ask = (await tools(apps, true, P1)).all.find((t) => t.name === CONNECT_TOOL)!;
    expect(JSON.parse(ask.keepAs!(JSON.stringify({ needs: [{ app: appKey(app.url), why: "The plan is there" }] })))).toMatchObject({ project: P1, needs: [{ had: [] }] });
    // By the project's name, with a way to have it in this thread alone. An integration is asked for the same way.
    const said = { needs: [{ app: appKey(app.url), why: "The plan is there" }] };
    const named = { ...chat(P1), projectTag: "Client site", kind: "conversation" } as Session;
    const mine = (await appTools(apps, "ann", named, true, null, async () => [{ id: "openui", name: "OpenUI" }])).find((t) => t.name === CONNECT_TOOL)!;
    const asked = (needs: object) => questionIn([{ id: "1", name: CONNECT_TOOL, arguments: mine.keepAs!(JSON.stringify(needs)) }])!;
    expect(asked(said)).toMatchObject({ question: expect.stringMatching(/^Use .+ in Client site\?$/), choices: [{ label: "Use it" }, { label: "Only in this thread" }, { label: "Not now" }] });
    expect(asked({ needs: [{ app: "integration:openui", why: "It draws screens" }, { app: "integration:made-up", why: "x" }] })).toMatchObject({ question: "Use OpenUI in Client site?", connect: { needs: [{ integration: "openui", had: [] }] } });
    // One added for another project is there to use here too, not to sign in to again.
    await apps.choose("ann", { place: { in: "project", id: P1! }, app: app.url });
    await apps.change("ann", (await apps.list("ann"))[0]!.id, { onlyProject: P2! });
    const other = (await appTools(apps, "ann", named, true)).find((t) => t.name === CONNECT_TOOL)!;
    expect(JSON.parse(other.keepAs!(JSON.stringify(said)))).toMatchObject({ needs: [{ outOf: "Client site", had: [] }] });
  });

  it("can't turn to an account kept for another project", async () => {
    const { apps, signIn } = setup();
    const [, , other] = [await signIn("a@x.example"), await signIn("b@x.example"), await signIn("c@x.example", { another: true, project: P1! })];
    expect(await (await tools(apps, true, P2)).use!.run(JSON.stringify({ account: other.id }), go)).toContain("no such account");
  });
});

it("lists this computer's GitHub accounts with the rest, and never signs out of them", async () => {
  const id = "77777777-7777-4777-8777-777777777777";
  const hub = { id, name: "GitHub", url: "https://github.com", account: "ann", usedBy: "agents", kind: null, onlyProject: null, listed: true, enabled: true, state: "connected", rules: { read: "ask", change: "ask", delete: "never" }, abilities: [], addedAt: new Date(0).toISOString(), changedAt: new Date(0).toISOString() };
  const said: unknown[] = [];
  const gitHub = {
    list: async () => [hub], choices: async () => [], has: async (it: string) => it === id,
    choose: async (...it: unknown[]) => (said.push(it), true), change: async (it: string) => (it === id ? hub : null), remove: async (it: string) => it === id,
    signIn: async () => ({ signIn: "https://github.com/login/device", code: "AB12-34CD", opened: true }), reach: async () => null,
  } as unknown as Parameters<typeof createConnectedApps>[0]["gitHub"];
  const app = fakeApp({ people: true });
  const apps = createConnectedApps({ db, sealer: createSealer(Buffer.alloc(32, 7).toString("base64")), redirectUrl: "https://warpcore.example.com/back", fetchFn: outsideFetch(app.fetchFn), gitHub: gitHub! });
  expect((await apps.here("ann", chat())).map((it) => [it.app, it.account?.account])).toEqual([["GitHub", "ann"]]);
  expect(await apps.add("ann", hub.url)).toMatchObject({ code: "AB12-34CD" });
  expect(await apps.signInAgain("ann", id)).toMatchObject({ opened: true });
  await apps.choose("ann", { place: { in: "default" }, app: hub.url, account: id });
  expect(said).toEqual([[{ in: "default" }, id]]);
  // It gives chats nothing to do. They can only ask for it.
  expect((await appTools(apps, "ann", chat(), true)).map((t) => t.name)).toEqual([CONNECT_TOOL]);
  await expect(apps.reach("ann", id)).rejects.toMatchObject({ code: "no_answer" });
  await expect(apps.change("ann", CHAT!, {})).rejects.toMatchObject({ code: "not_found" });
  await apps.remove("ann", id);
});

it("knows whose account it is only from an ability made for that, and one clear answer", () => {
  const tool = (name: string, more: object = {}) => ({ name, title: name, kind: "read" as const, description: "", parameters: {}, ...more });
  expect(whoTool([tool("search"), tool("notion-get-self")])).toBe("notion-get-self");
  expect(whoTool([tool("whoami", { kind: "change" }), tool("get_me", { parameters: { required: ["id"] } }), tool("show_me")])).toBeNull();
  expect(whoIn('{"email":"Ann@Home.example","name":"Ann"}')).toBe("ann@home.example");
  expect(whoIn("ann@home.example, bob@home.example")).toBeNull();
});

it("leaves an app with no accounts here without an answer", () => {
  expect(pick([], [], "https://x.example.com/mcp", { id: CHAT!, projectId: null })).toEqual({ off: false, account: null, free: [], ask: [] });
});

it("an app put in a chat by hand is used there, whatever its project leaves out", () => {
  const app = "https://x.example.com/mcp";
  const one = (id: string, more: object = {}) => ({ id, account: id, usedBy: "agents" as const, kind: null, onlyProject: null, enabled: true, state: "connected" as const, ...more });
  const [a, b] = [one(P1!), one(P2!, { usedBy: "me", kind: "work" })];
  const off = [{ place: { in: "project" as const, id: P1! }, app, account: null }];
  const added = [{ kind: "app" as const, id: app, name: "X", by: "you" as const, out: false }];
  const where = { id: CHAT!, projectId: P1! };
  expect(pick([a], off, app, where).off).toBe(true);
  expect(pick([a], off, app, { ...where, added })).toMatchObject({ off: false, account: a });
  // What an agent found opens nothing.
  expect(pick([a], off, app, { ...where, added: [{ ...added[0]!, by: "agent" }] }).off).toBe(true);
  // Its only account needs no second yes. One of several still does, and one turned off stays off.
  expect(pick([b], [], app, { ...where, added })).toMatchObject({ account: b, ask: [] });
  expect(pick([a, b], [], app, { ...where, added })).toMatchObject({ account: a, ask: [b] });
  expect(pick([one(P1!, { onlyProject: P2 })], [], app, { ...where, added }).account).not.toBeNull();
  expect(pick([one(P1!, { enabled: false })], [], app, { ...where, added }).account).toBeNull();
});
