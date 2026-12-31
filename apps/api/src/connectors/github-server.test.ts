import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { GITHUB_URL } from "@warpcore/contracts/connected-apps";
import type { Db } from "../db/client";
import { accountChoices, connectedApps } from "../db/schema";
import { createSealer } from "../sources/seal";
import { createConnectedApps } from "./apps";
import { createServerGitHub } from "./github-server";

const [P1, CHAT] = ["11111111-1111-4111-8111-111111111111", "33333333-3333-4333-8333-333333333333"];
const inChat = { id: CHAT, projectId: P1 };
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

/** GitHub, with `who` at its page. `repos`: what each person picked for Warpcore, and whether they may change it. */
function server(repos: Record<string, Record<string, boolean>>) {
  const world = { off: false, who: "ann", answers: [] as object[], clock: 1_000_000_000_000, ends: false, revoked: new Set<string>(), refreshes: [] as string[], repos, codes: 0 };
  let n = 0;
  const give = (who: string) => ({ access_token: `t-${who}-${++n}`, refresh_token: `r-${who}-${n}`, ...(world.ends ? { expires_in: 28_800 } : {}) });
  const people = ["ann", "ann-bots", "bea"];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const { hostname, pathname } = new URL(String(url));
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, string>) : {};
    if (hostname === "github.com") {
      expect(body.client_id).toBe("Iv-test");
      if (pathname === "/login/device/code" && world.off) return Response.json({ error: "device_flow_disabled" });
      if (pathname === "/login/device/code") return Response.json({ device_code: `d${++world.codes}`, user_code: "AB12-34CD", expires_in: 900, interval: 5 });
      if (body.grant_type === "refresh_token") {
        world.refreshes.push(body.refresh_token!);
        const [, who, at] = /^r-(.+)-(\d+)$/.exec(body.refresh_token!)!;
        return Response.json(world.revoked.has(who!) || Number(at) !== n ? { error: "bad_refresh_token" } : give(who!));
      }
      return Response.json(world.answers.shift() ?? give(world.who));
    }
    const who = /^Bearer t-(.+)-\d+$/.exec(new Headers(init?.headers).get("authorization") ?? "")![1]!;
    if (world.revoked.has(who)) return Response.json({}, { status: 401 });
    if (pathname === "/user") return Response.json({ id: people.indexOf(who) + 1, login: who });
    if (pathname === "/user/installations") return Response.json({ installations: [{ id: 9, permissions: { contents: "write", pull_requests: "write" } }] });
    const all = Object.entries(world.repos[who] ?? {});
    return Response.json({ total_count: all.length, repositories: all.map(([full_name, push]) => ({ full_name, permissions: { push } })) });
  }) as typeof fetch;
  const sealer = createSealer(Buffer.alloc(32, 7).toString("base64"));
  const hub = createServerGitHub({ db, sealer, app: { clientId: "Iv-test", slug: "warpcore" }, fetchFn, now: () => world.clock, wait: async (ms) => void (world.clock += ms) });
  const apps = createConnectedApps({ db, sealer, redirectUrl: "https://warpcore.example.com/back", fetchFn, now: () => world.clock, serverGitHub: hub });
  const signIn = async (who: string, sub = "ann") => {
    world.who = who;
    world.clock += 1000;
    const before = JSON.stringify(await apps.list(sub));
    expect(await apps.add(sub, GITHUB_URL, undefined, undefined, { another: true })).toEqual({ signIn: "https://github.com/login/device", code: "AB12-34CD" });
    return vi.waitFor(async () => {
      const now = await apps.list(sub);
      expect(JSON.stringify(now)).not.toBe(before);
      return now.find((it) => it.account === who)!;
    });
  };
  const as = async (repo: string, where = inChat) => (await hub.signInFor("ann", repo, where, await apps.choices("ann")))?.replace(/^t-|-\d+$/g, "");
  return { world, hub, apps, signIn, as };
}

it("signs in to several accounts with a code, and tells one that's back from a new one", async () => {
  const { world, apps, signIn } = server({});
  world.answers.push({ error: "authorization_pending" }, { error: "slow_down" });
  expect(await signIn("ann")).toMatchObject({ name: "GitHub", url: GITHUB_URL, usedBy: "agents", state: "connected", abilities: [] });
  const bots = await signIn("ann-bots");
  expect(bots).toMatchObject({ usedBy: "you" });
  expect(bots.addedAt).toBe(bots.changedAt);
  const again = await signIn("ann-bots");
  expect(again.id).toBe(bots.id);
  expect(again.changedAt).not.toBe(again.addedAt);
  expect(await apps.list("ann")).toHaveLength(2);
  // Another person's list is their own, and nothing that signs in is readable in the table.
  expect(await apps.list("bea")).toEqual([]);
  for (const row of await db.select().from(connectedApps)) expect(Buffer.from(row.signInSealed!).toString("latin1")).not.toContain("t-ann");
});

it("adds nothing when the person says no on GitHub", async () => {
  const { world, apps } = server({});
  world.answers.push({ error: "access_denied" });
  await apps.add("ann", GITHUB_URL);
  await vi.waitFor(() => expect(world.answers).toEqual([]));
  expect(await apps.list("ann")).toEqual([]);
});

it("works as the chat's pick, then the project's, and never as somebody else instead", async () => {
  const { apps, hub, signIn, as, world } = server({ ann: { "ann/site": true }, "ann-bots": { "ann/site": true } });
  expect(await as("ann/site")).toBeUndefined();
  const [ann, bots] = [await signIn("ann"), await signIn("ann-bots")];
  expect(await as("ann/site")).toBe("ann");
  await apps.choose("ann", { place: { in: "project", id: P1 }, app: GITHUB_URL, account: bots.id });
  expect(await as("ann/site")).toBe("ann-bots");
  await apps.choose("ann", { place: { in: "chat", id: CHAT }, app: GITHUB_URL, account: ann.id });
  expect(await as("ann/site")).toBe("ann");
  expect(await apps.worksOn("ann", "ann/site", inChat, true)).toEqual({ account: ann.id, picked: true, off: false, can: { [ann.id]: true, [bots.id]: true }, owner: null, grant: null });
  world.revoked.add("ann");
  world.clock += 10 * 60_000;
  // It finds out by asking, and says so from then on.
  await as("ann/site").catch(() => undefined);
  await expect(as("ann/site")).rejects.toThrow("ann is signed out of GitHub");
  expect((await apps.list("ann"))[0]).toMatchObject({ id: ann.id, state: "needs_signin" });
  await apps.choose("ann", { place: { in: "project", id: P1 }, app: GITHUB_URL, account: null });
  await expect(as("ann/site")).rejects.toThrow("doesn't use GitHub");
  expect(await hub.signInFor("bea", "ann/site", inChat, [])).toBeNull();
});

it("says when an account can't change a repo, where to give it access, and sees when that's done", async () => {
  const repos: Record<string, Record<string, boolean>> = { ann: { "ann/site": true }, "ann-bots": { "ann/site": false } };
  const { apps, signIn, as, world } = server(repos);
  const [ann, bots] = [await signIn("ann"), await signIn("ann-bots")];
  await apps.choose("ann", { place: { in: "chat", id: CHAT }, app: GITHUB_URL, account: bots.id });
  await expect(as("ann/site")).rejects.toThrow("ann-bots can't change ann/site");
  expect(await apps.worksOn("ann", "ann/site", inChat, true)).toMatchObject({ can: { [ann.id]: true, [bots.id]: false }, grant: "https://github.com/ann/site/settings/access" });
  expect(await apps.worksOn("ann", "ann/other", inChat, true)).toMatchObject({ grant: "https://github.com/apps/warpcore/installations/new" });
  expect(await apps.reach("ann", bots.id)).toEqual({ repos: [{ repo: "ann/site", change: false }], more: false, grant: "https://github.com/apps/warpcore/installations/new" });
  await expect(apps.reach("bea", bots.id)).rejects.toMatchObject({ code: "not_found" });
  repos["ann-bots"] = { "ann/site": true };
  world.clock += 5_000;
  expect(await as("ann/site")).toBe("ann-bots");
});

it("renews a sign-in once before it ends, and one GitHub ended waits for the person", async () => {
  const { world, signIn, as, apps } = server({ ann: { "ann/site": true } });
  world.ends = true;
  await signIn("ann");
  world.clock += 8 * 60 * 60_000;
  expect(await Promise.all([as("ann/site"), as("ann/site")])).toEqual(["ann", "ann"]);
  expect(world.refreshes).toEqual(["r-ann-1"]);
  world.revoked.add("ann");
  world.clock += 8 * 60 * 60_000;
  await expect(as("ann/site")).rejects.toThrow("signed out");
  expect((await apps.list("ann"))[0]!.state).toBe("needs_signin");
});

it("removing one forgets its sign-in, and reads never use another person's", async () => {
  const { apps, hub, signIn } = server({ ann: { "ann/site": true }, bea: { "bea/shop": true } });
  const ann = await signIn("ann");
  expect(await hub.reads("ann/site")).toMatch(/^t-ann-/);
  expect(await hub.reads("ann/none")).toBeNull();
  await signIn("bea", "bea");
  expect(await hub.reads("ann/site")).toBeNull();
  await apps.remove("ann", ann.id);
  expect(await db.select().from(connectedApps).where(eq(connectedApps.ownerSub, "ann"))).toEqual([]);
});

it("says so when GitHub gives no code", async () => {
  const { world, apps } = server({});
  world.off = true;
  await expect(apps.add("ann", GITHUB_URL)).rejects.toMatchObject({ code: "no_code" });
});
