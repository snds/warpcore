import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import type { Db } from "../db/client";
import type { SessionStore } from "../sessions/store";
import { ownersFrom } from "./routes";
import { allowed, channelOf, fetchManifest, GITHUB_HOSTS, isNewer, parseVersion, WARPCORE_FEED } from "./rules";
import { createUpdates, dbSwitch, updateCommand, type SwitchStore } from "./service";

const RUNNING = "0.1.0-main.20261108010203";
const NEWER = "0.1.0-main.20261109010203";
const manifest = (over: Record<string, unknown> = {}) => ({
  app: "warpcore",
  version: NEWER,
  commit: "a".repeat(40),
  byHand: false,
  byHandAt: null,
  images: { web: { repository: "ghcr.io/snds/warpcore-web", digest: `sha256:${"b".repeat(64)}` } },
  ...over,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
/** GitHub's own shape: the release download redirects to an asset host. */
const github =
  (body: unknown, assetHost = "release-assets.githubusercontent.com") =>
  async (url: string | URL | Request) =>
    String(url).startsWith("https://github.com/") ? new Response(null, { status: 302, headers: { location: `https://${assetHost}/x/latest.json?sig=1` } }) : json(body);
const memorySwitch = (on = true): SwitchStore & { on: boolean } => {
  const s = { on, get: async () => s.on, set: async (v: boolean) => void (s.on = v) };
  return s;
};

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

describe("the server's updates", () => {
  const make = (fetchFn: typeof fetch, version: string | null = RUNNING, sw = memorySwitch()) => createUpdates({ version, srcDir: "/srv/warpcore src", switch: sw, fetchFn, now: () => 0 });

  it("offers a newer build with the command for this server", async () => {
    const status = await make(github(manifest()) as typeof fetch).check();
    expect(status).toMatchObject({ state: "available", offered: NEWER, byHand: false, checkedAt: "1970-01-01T00:00:00.000Z" });
    expect(status.install).toEqual({ kind: "command", command: updateCommand("/srv/warpcore src") });
    expect(status.install?.command).toMatch(/^cd '\/srv\/warpcore src' && git pull && /);
  });

  it("is up to date on the published build, and says why a check failed", async () => {
    expect(await make(github(manifest({ version: RUNNING })) as typeof fetch).check()).toMatchObject({ state: "up_to_date", offered: null, install: null });
    const failed = await make((async () => json({}, 503)) as unknown as typeof fetch).check();
    expect(failed).toMatchObject({ state: "failed", error: expect.stringMatching(/503/) });
  });

  it("asks for hands when any build since this one changed what no image carries", async () => {
    expect((await make(github(manifest({ byHandAt: "0.1.0-main.20261108120000" })) as typeof fetch).check()).byHand).toBe(true);
    expect((await make(github(manifest({ byHandAt: "0.1.0-main.20261101000000" })) as typeof fetch).check()).byHand).toBe(false);
  });

  it("doesn't check a build made without a version", async () => {
    const fetchFn = vi.fn();
    const status = await make(fetchFn as unknown as typeof fetch, null).check();
    expect(status).toMatchObject({ enabled: false, state: "idle", off: expect.stringMatching(/source/) });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("checks at start and then on a timer only with the switch on", async () => {
    const fetchFn = vi.fn(github(manifest()));
    const off = make(fetchFn as typeof fetch, RUNNING, memorySwitch(false));
    (await off.start())();
    expect(fetchFn).not.toHaveBeenCalled();
    expect(off.status().autoCheck).toBe(false);
    const on = make(fetchFn as typeof fetch);
    const stop = await on.start();
    await vi.waitFor(() => expect(on.status().state).toBe("available"));
    stop();
  });

  it("keeps the switch in the database, on by default", async () => {
    const client = new PGlite();
    await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
    const sw = dbSwitch(drizzle(client) as unknown as Db);
    expect(await sw.get()).toBe(true);
    await sw.set(false);
    expect(await sw.get()).toBe(false);
    await sw.set(true);
    expect(await sw.get()).toBe(true);
    // Migrating a fresh PGlite is slow beside the other suites.
  }, 60_000);
});

describe("Settings → Updates", () => {
  let app: ReturnType<typeof createApp>;
  const sw = memorySwitch();
  const verify = async (token: string) => ({ email: `${token}@example.com`, sub: token });
  const call = (who: string, path: string, init: RequestInit = {}) => app.request(`/api/updates${path}`, { ...init, headers: { [ACCESS_HEADER]: who, "content-type": "application/json" } });

  beforeAll(() => {
    const service = createUpdates({ version: RUNNING, srcDir: "/srv/w", switch: sw, fetchFn: github(manifest()) as typeof fetch });
    app = createApp({ verify }, {} as SessionStore, null, null, null, undefined, null, null, null, null, { service, isOwner: ownersFrom(["Owner@example.com"]) });
  });

  it("doesn't exist for anyone but an owner", async () => {
    for (const path of ["", "/check"]) expect((await call("guest", path, path ? { method: "POST" } : {})).status).toBe(404);
    expect((await call("guest", "/auto", { method: "PUT", body: JSON.stringify({ on: false }) })).status).toBe(404);
    expect(sw.on).toBe(true);
  });

  it("checks and switches for the owner", async () => {
    expect(await (await call("owner", "")).json()).toMatchObject({ status: { version: RUNNING, state: "idle" } });
    expect(await (await call("owner", "/check", { method: "POST" })).json()).toMatchObject({ status: { state: "available", offered: NEWER } });
    expect(await (await call("owner", "/auto", { method: "PUT", body: JSON.stringify({ on: false }) })).json()).toMatchObject({ status: { autoCheck: false } });
    expect(sw.on).toBe(false);
    expect((await call("owner", "/auto", { method: "PUT", body: "{}" })).status).toBe(400);
  });
});
