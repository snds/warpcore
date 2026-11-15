import { mkdirSync, mkdtempSync } from "node:fs";
import { createHmac } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import type { Db } from "../db/client";
import type { SessionStore } from "../sessions/store";
import { createHelperClient, HelperRefused, replyInput, requestInput, type HelperClient, type StatusReply } from "./helper";
import { ownersFrom } from "./routes";
import { allowed, channelOf, fetchManifest, GITHUB_HOSTS, isNewer, parseVersion, WARPCORE_FEED } from "./rules";
import { backupsIn, createUpdates, dbMemory, memoryMemory, updateCommand, type UpdateTasks } from "./service";

const RUNNING = "0.1.0-main.20261108010203";
const NEWER = "0.1.0-main.20261109010203";
const DIGEST = (c: string) => `sha256:${c.repeat(64)}`;
const IMAGES = {
  web: { repository: "ghcr.io/snds/warpcore-web", digest: DIGEST("a") },
  api: { repository: "ghcr.io/snds/warpcore-api", digest: DIGEST("b") },
  sandbox: { repository: "ghcr.io/snds/warpcore-sandbox", digest: DIGEST("c") },
};
const manifest = (over: Record<string, unknown> = {}) => ({ app: "warpcore", version: NEWER, commit: "a".repeat(40), byHand: false, byHandAt: null, images: IMAGES, ...over });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
/** GitHub's own shape: the release download redirects to an asset host. */
const github =
  (body: unknown, assetHost = "release-assets.githubusercontent.com") =>
  async (url: string | URL | Request) =>
    String(url).startsWith("https://github.com/") ? new Response(null, { status: 302, headers: { location: `https://${assetHost}/x/latest.json?sig=1` } }) : json(body);
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("the update rules", () => {
  it("orders versions as semver, numeric pre-release fields as numbers", () => {
    expect(isNewer(RUNNING, NEWER)).toBe(true);
    expect(isNewer(NEWER, RUNNING)).toBe(false);
    expect(isNewer(RUNNING, RUNNING)).toBe(false);
    expect(isNewer("0.1.0-main.9", "0.1.0-main.10")).toBe(true);
    expect(isNewer("0.1.0-main.1", "0.1.0")).toBe(true);
    expect(isNewer(RUNNING, "not a version")).toBe(false);
  });

  it("follows main for a main build, stable for a plain one", () => {
    expect(channelOf(parseVersion(RUNNING)!)).toBe("main");
    expect(channelOf(parseVersion("1.0.0")!)).toBe("stable");
  });

  it("takes updates only over https, from GitHub, on its usual port, without a user name", () => {
    expect(allowed(WARPCORE_FEED.mainEndpoint, GITHUB_HOSTS)).toBeNull();
    expect(allowed("http://github.com/x", GITHUB_HOSTS)).toMatch(/https/);
    expect(allowed("https://evil.example/x", GITHUB_HOSTS)).toMatch(/evil\.example/);
    expect(allowed("https://github.com:8443/x", GITHUB_HOSTS)).toMatch(/port/);
    expect(allowed("https://me:pw@github.com/x", GITHUB_HOSTS)).toMatch(/user name/);
  });

  it("checks every redirect, and sends nothing about the server", async () => {
    const seen: RequestInit[] = [];
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      seen.push(init ?? {});
      return github(manifest())(url);
    });
    await expect(fetchManifest(WARPCORE_FEED.mainEndpoint, GITHUB_HOSTS, fetchFn as typeof fetch)).resolves.toMatchObject({ version: NEWER });
    expect(seen.every((i) => i.redirect === "manual" && i.credentials === "omit")).toBe(true);
    expect(seen.flatMap((i) => Object.keys((i.headers as Record<string, string>) ?? {}))).toEqual(["accept", "accept"]);
    await expect(fetchManifest(WARPCORE_FEED.mainEndpoint, GITHUB_HOSTS, github(manifest(), "evil.example") as typeof fetch)).rejects.toThrow(/evil\.example/);
  });

  it("refuses a manifest that isn't one", async () => {
    await expect(fetchManifest(WARPCORE_FEED.mainEndpoint, GITHUB_HOSTS, github({ version: NEWER }) as typeof fetch)).rejects.toThrow(/isn't valid/);
  });
});

describe("the helper client", () => {
  const KEY = "ab".repeat(32);
  const config = { url: "http://host-helper:7480", stack: "warpcore", key: KEY };
  const sign = (input: string, key = KEY) => createHmac("sha256", Buffer.from(key, "hex")).update(input).digest("hex");

  /** The helper's side of the wire: checks the request's signature, and signs its reply over the nonce. */
  const fakeHelper = (answer: (path: string, body: unknown) => { status: number; body: unknown }, replyKey = KEY) =>
    vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      const h = init!.headers as Record<string, string>;
      const body = String(init!.body);
      expect(h["x-helper-signature"]).toBe(sign(requestInput("POST", path, h["x-helper-stack"]!, Number(h["x-helper-time"]), h["x-helper-nonce"]!, body)));
      expect(h["x-helper-nonce"]).toMatch(/^[0-9a-f]{32}$/);
      const { status, body: out } = answer(path, JSON.parse(body));
      const text = JSON.stringify(out);
      return new Response(text, { status, headers: { "x-helper-signature": sign(replyInput(h["x-helper-nonce"]!, status, text), replyKey) } });
    });

  it("signs every call, and sends the version and every image's digest", async () => {
    const fetchFn = fakeHelper((path, body) => {
      if (path === "/v1/update") {
        expect(body).toEqual({ tag: NEWER, expect_digests: { "ghcr.io/snds/warpcore-web": DIGEST("a") } });
        return { status: 200, body: { stack: "warpcore", pulled: "x", digest: DIGEST("a"), services: ["web", "api", "sandbox"] } };
      }
      return { status: 200, body: { stack: "warpcore", repository: "r", services: [] } };
    });
    const client = createHelperClient(config, { fetchFn: fetchFn as typeof fetch });
    await expect(client.update(NEWER, { "ghcr.io/snds/warpcore-web": DIGEST("a") })).resolves.toMatchObject({ services: ["web", "api", "sandbox"] });
    await expect(client.status()).resolves.toMatchObject({ progress: {} });
  });

  it("says the helper's own sentence when it refuses", async () => {
    const client = createHelperClient(config, { fetchFn: fakeHelper(() => ({ status: 409, body: { error: "busy", message: "Another change is running." } })) as typeof fetch });
    await expect(client.restart()).rejects.toThrow(new HelperRefused("busy", "Another change is running."));
  });

  it("doesn't believe an answer signed with another key", async () => {
    const client = createHelperClient(config, { fetchFn: fakeHelper(() => ({ status: 200, body: {} }), "cd".repeat(32)) as typeof fetch });
    await expect(client.restart()).rejects.toThrow(/wasn't signed/);
  });
});

/** A helper that runs an update the way the real one does: steps in `status`, and how it ended in `last`. */
function scriptedHelper(end: { ok: boolean; failed_step?: string; after?: { ok: boolean; output: string } }) {
  let progress: StatusReply["progress"] = {};
  let release: () => void = () => {};
  const helper: HelperClient & { finishNow(): void; updates: [string, Record<string, string>][] } = {
    updates: [],
    status: async () => ({ stack: "warpcore", services: [], progress }),
    update(tag, digests) {
      helper.updates.push([tag, digests]);
      progress = { running: { operation: "update", step: "pull", started: 1_000 } };
      return new Promise((done, fail) => {
        release = () => {
          progress = { last: { operation: "update", started: 1_000, finished: 1_100, ok: end.ok, failed_step: end.failed_step, error: end.ok ? undefined : { error: "x", message: "It stopped." }, after: end.after ? { service: "sandbox", ok: end.after.ok, output: end.after.output } : undefined } };
          if (end.ok) done({ stack: "warpcore", services: [] });
          else fail(new HelperRefused("x", "It stopped."));
        };
      });
    },
    restart: vi.fn(async () => {}),
    finishNow: () => release(),
  };
  return helper;
}

const fakeTasks = (blockers: { id: string; title: string }[] = []): UpdateTasks & { held: boolean[] } => {
  const held: boolean[] = [];
  return { held, holdingVms: async () => blockers, hold: (on) => void held.push(on) };
};

describe("the server's updates", () => {
  const make = (fetchFn: typeof fetch, version: string | null = RUNNING, extra: Partial<Parameters<typeof createUpdates>[0]> = {}) =>
    createUpdates({ version, srcDir: "/srv/warpcore src", memory: memoryMemory(), fetchFn, now: () => 1_000_000, followMs: 5, ...extra });

  it("offers the command for a newer build without a helper, and says the helper is why", async () => {
    const status = await make(github(manifest()) as typeof fetch).check();
    expect(status).toMatchObject({ state: "available", offered: NEWER, byHand: false, canReload: false, checkedAt: "1970-01-01T00:16:40.000Z" });
    expect(status.install).toEqual({ kind: "command", command: updateCommand("/srv/warpcore src"), reason: "no-helper" });
    expect(updateCommand("/srv/warpcore src")).toMatch(/^cd '\/srv\/warpcore src' && git pull && /);
  });

  it("offers one click with a helper, but the command when the build needs hands, and says so", async () => {
    const helper = scriptedHelper({ ok: true });
    expect((await make(github(manifest()) as typeof fetch, RUNNING, { helper }).check()).install).toEqual({ kind: "helper" });
    const byHand = await make(github(manifest({ byHandAt: "0.1.0-main.20261108120000" })) as typeof fetch, RUNNING, { helper }).check();
    expect(byHand).toMatchObject({ byHand: true, install: { kind: "command", reason: "by-hand" } });
    // Without a helper too, a by-hand build names the step it needs, not the setup.
    expect((await make(github(manifest({ byHand: true })) as typeof fetch).check()).install).toMatchObject({ kind: "command", reason: "by-hand" });
    expect((await make(github(manifest({ byHandAt: "0.1.0-main.20261101000000" })) as typeof fetch).check()).byHand).toBe(false);
  });

  it("is up to date on the published build, and says why a check failed", async () => {
    expect(await make(github(manifest({ version: RUNNING })) as typeof fetch).check()).toMatchObject({ state: "up_to_date", offered: null, install: null });
    expect(await make((async () => json({}, 503)) as unknown as typeof fetch).check()).toMatchObject({ state: "failed", error: expect.stringMatching(/503/) });
  });

  it("doesn't check a build made without a version", async () => {
    const fetchFn = vi.fn();
    expect(await make(fetchFn as unknown as typeof fetch, null).check()).toMatchObject({ enabled: false, state: "idle", off: expect.stringMatching(/source/) });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("checks at start and then on a timer only with the switch on", async () => {
    const fetchFn = vi.fn(github(manifest()));
    const memory = memoryMemory();
    memory.state.auto = false;
    const off = make(fetchFn as typeof fetch, RUNNING, { memory });
    (await off.start())();
    expect(fetchFn).not.toHaveBeenCalled();
    expect((await off.status()).autoCheck).toBe(false);
    const on = make(fetchFn as typeof fetch);
    const stop = await on.start();
    await vi.waitFor(async () => expect((await on.status()).state).toBe("available"));
    stop();
  });

  it("refuses while a task holds a VM, and names it", async () => {
    const helper = scriptedHelper({ ok: true });
    const updates = make(github(manifest()) as typeof fetch, RUNNING, { helper, tasks: fakeTasks([{ id: "t1", title: "Fix the login" }]) });
    await updates.check();
    await expect(updates.update()).rejects.toThrow("Updating waits for Fix the login.");
    await expect(updates.reload()).rejects.toThrow("Reloading waits for Fix the login.");
    expect((await updates.status()).blockers).toEqual([{ id: "t1", title: "Fix the login" }]);
    expect(helper.updates).toEqual([]);
  });

  it("refuses a build that needs hands, and one that isn't newer", async () => {
    const helper = scriptedHelper({ ok: true });
    const byHand = make(github(manifest({ byHand: true })) as typeof fetch, RUNNING, { helper });
    await byHand.check();
    await expect(byHand.update()).rejects.toThrow(/command/);
    const same = make(github(manifest({ version: RUNNING })) as typeof fetch, RUNNING, { helper });
    await same.check();
    await expect(same.update()).rejects.toThrow(/nothing newer/);
  });

  it("updates through the helper, holds new tasks, and records the backup and self-test", async () => {
    const helper = scriptedHelper({ ok: true, after: { ok: false, output: "escape test failed" } });
    const tasks = fakeTasks();
    const memory = memoryMemory();
    const dir = mkdtempSync(join(tmpdir(), "backups-"));
    // backup.sh names by when it started, UTC; 1_000 s is 1970-01-01T00:16:40Z.
    for (const name of ["1970-01-01T001500Z", "1970-01-01T001645Z", "not-a-backup"]) mkdirSync(join(dir, name));
    const updates = make(github(manifest()) as typeof fetch, RUNNING, { helper, tasks, memory, backups: backupsIn(dir) });
    await updates.check();
    expect(await updates.update()).toMatchObject({ state: "updating" });
    expect(helper.updates).toEqual([[NEWER, { "ghcr.io/snds/warpcore-web": DIGEST("a"), "ghcr.io/snds/warpcore-api": DIGEST("b"), "ghcr.io/snds/warpcore-sandbox": DIGEST("c") }]]);
    expect(tasks.held).toEqual([true]);
    expect(memory.state.pending).toMatchObject({ to: NEWER, from: RUNNING });
    await vi.waitFor(async () => expect((await updates.status()).step).toBe("pull"));
    helper.finishNow();
    await vi.waitFor(() => expect(memory.state.pending).toBeNull());
    expect(tasks.held).toEqual([true, false]);
    expect(memory.state.history[0]).toEqual({ version: NEWER, from: RUNNING, at: "1970-01-01T00:16:40.000Z", ok: true, failedStep: null, error: null, backup: "1970-01-01T001645Z", selfTest: { ok: false, output: "escape test failed" } });
  });

  it("writes down where a failed update stopped, with no backup when the backup step failed", async () => {
    const helper = scriptedHelper({ ok: false, failed_step: "before" });
    const tasks = fakeTasks();
    const memory = memoryMemory();
    const updates = make(github(manifest()) as typeof fetch, RUNNING, { helper, tasks, memory });
    await updates.check();
    await updates.update();
    helper.finishNow();
    await vi.waitFor(() => expect(memory.state.history).toHaveLength(1));
    expect(memory.state.history[0]).toMatchObject({ ok: false, failedStep: "before", error: "It stopped.", backup: null });
    expect(tasks.held).toEqual([true, false]);
  });

  it("finishes an update that restarted this API, from the helper's record, holding tasks until then", async () => {
    const helper = scriptedHelper({ ok: true });
    const memory = memoryMemory();
    memory.state.pending = { to: NEWER, from: RUNNING, startedAt: 1_000_000 };
    void helper.update(NEWER, {});
    helper.finishNow();
    const tasks = fakeTasks();
    const updates = make(github(manifest({ version: NEWER })) as typeof fetch, NEWER, { helper, tasks, memory });
    const stop = await updates.start();
    expect(tasks.held[0]).toBe(true);
    await vi.waitFor(() => expect(memory.state.history[0]).toMatchObject({ version: NEWER, ok: true }));
    expect(tasks.held.at(-1)).toBe(false);
    await vi.waitFor(async () => expect((await updates.status()).state).toBe("up_to_date"));
    stop();
  });

  it("reloads through the helper", async () => {
    const helper = scriptedHelper({ ok: true });
    const updates = make(github(manifest()) as typeof fetch, RUNNING, { helper, tasks: fakeTasks() });
    expect(await updates.reload()).toMatchObject({ state: "reloading" });
    await flush();
    expect(helper.restart).toHaveBeenCalled();
  });

  it("keeps what matters across restarts in the database", async () => {
    const client = new PGlite();
    await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
    const memory = dbMemory(drizzle(client) as unknown as Db);
    expect(await memory.autoCheck()).toBe(true);
    await memory.setAutoCheck(false);
    expect(await memory.autoCheck()).toBe(false);
    await memory.setPending({ to: NEWER, from: RUNNING, startedAt: 1 });
    expect(await memory.pending()).toEqual({ to: NEWER, from: RUNNING, startedAt: 1 });
    await memory.setPending(null);
    expect(await memory.pending()).toBeNull();
    const entry = { version: NEWER, from: RUNNING, at: "1970-01-01T00:00:00.000Z", ok: true, failedStep: null, error: null, backup: null, selfTest: null };
    for (let i = 0; i < 12; i++) await memory.record(entry);
    expect(await memory.history()).toHaveLength(10);
    // Migrating a fresh PGlite is slow beside the other suites.
  }, 60_000);
});

describe("Settings → Updates", () => {
  let app: ReturnType<typeof createApp>;
  const memory = memoryMemory();
  const helper = scriptedHelper({ ok: true });
  const verify = async (token: string) => ({ email: `${token}@example.com`, sub: token });
  const call = (who: string, path: string, init: RequestInit = {}) => app.request(`/api/updates${path}`, { ...init, headers: { [ACCESS_HEADER]: who, "content-type": "application/json" } });

  beforeAll(() => {
    const service = createUpdates({ version: RUNNING, srcDir: "/srv/w", memory, helper, tasks: fakeTasks(), fetchFn: github(manifest()) as typeof fetch, followMs: 5 });
    app = createApp({ verify }, {} as SessionStore, null, null, null, undefined, null, null, null, null, { service, isOwner: ownersFrom(["Owner@example.com"]) });
  });

  it("doesn't exist for anyone but an owner", async () => {
    for (const path of ["/check", "/update", "/reload"]) expect((await call("guest", path, { method: "POST" })).status).toBe(404);
    expect((await call("guest", "")).status).toBe(404);
    expect((await call("guest", "/auto", { method: "PUT", body: JSON.stringify({ on: false }) })).status).toBe(404);
    expect(memory.state.auto).toBe(true);
    expect(helper.updates).toEqual([]);
  });

  it("checks, switches and updates for the owner", async () => {
    expect(await (await call("owner", "")).json()).toMatchObject({ status: { version: RUNNING, state: "idle", canReload: true } });
    expect((await call("owner", "/update", { method: "POST" })).status).toBe(409);
    expect(await (await call("owner", "/check", { method: "POST" })).json()).toMatchObject({ status: { state: "available", offered: NEWER, install: { kind: "helper" } } });
    expect(await (await call("owner", "/auto", { method: "PUT", body: JSON.stringify({ on: false }) })).json()).toMatchObject({ status: { autoCheck: false } });
    expect(memory.state.auto).toBe(false);
    expect((await call("owner", "/auto", { method: "PUT", body: "{}" })).status).toBe(400);
    const started = await call("owner", "/update", { method: "POST" });
    expect(started.status).toBe(202);
    expect(await started.json()).toMatchObject({ status: { state: "updating" } });
    expect(helper.updates).toHaveLength(1);
  });
});
