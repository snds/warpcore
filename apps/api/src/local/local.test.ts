import { SignInFailed } from "../linear/sign-in";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import { loadConfig } from "../config";
import { identifyUpgrade } from "../docs/sync";
import type { SessionStore } from "../sessions/store";
import { LOCAL_COOKIE, LOCAL_IDENTITY } from "./door";
import { createLocal } from "./local";
import { holdFolder } from "./lock";

const key = "a-key-made-for-this-launch-and-no-other-0001";
const here = "127.0.0.1:8931";
const cookie = `${LOCAL_COOKIE}=${key}`;
let dir: string;
let send: (path: string, headers?: Record<string, string>, method?: string) => Promise<Response>;
let door: ReturnType<typeof createLocal>["door"];

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "warpcore-local-"));
  const web = join(dir, "web");
  await mkdir(join(web, "assets"), { recursive: true });
  await writeFile(join(web, "index.html"), '<head><meta name="warpcore-artifact-origin" content=""></head>');
  await writeFile(join(web, "build.json"), '{"build":"b1"}');
  await writeFile(join(web, "assets", "app-1.js"), "1");
  await writeFile(join(dir, "secret.json"), "secret");
  const local = createLocal({ key, port: 8931, databaseUrl: "postgres://unused", web });
  door = local.door;
  const fetch = await local.serving(createApp({ verify: door.verify }, {} as SessionStore), async (state) => {
    if (state === "refused") throw new SignInFailed("Linear said no.");
    if (state !== "made-here") throw new Error("invalid");
  });
  send = async (path, headers = {}, method = "GET") => fetch(new Request(`http://${here}${path}`, { method, headers: { host: here, ...headers } }));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("the door", () => {
  it("lets in the window that holds this launch's key", async () => {
    const res = await send("/api/me", { cookie: `other=1; ${cookie}`, origin: `http://${here}` });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ identity: LOCAL_IDENTITY });
  });

  it.each([
    ["no key", {}, 401],
    ["another launch's key", { cookie: `${LOCAL_COOKIE}=${key.replace("0001", "0002")}` }, 401],
    ["a key sent as an Access token", { [ACCESS_HEADER]: key }, 401],
    ["a page whose name points at this computer", { cookie, host: "evil.test:8931" }, 403],
    ["a page on another local port", { cookie, origin: "http://127.0.0.1:3000" }, 403],
    ["a page with no origin to name", { cookie, origin: "null" }, 403],
  ])("refuses %s", async (_name, headers, status) => {
    expect((await send("/api/me", headers as Record<string, string>)).status).toBe(status);
  });

  it("lets a provider's sign-in back in from the person's own browser, on its state alone", async () => {
    const back = (query: string, headers = {}) => send(`/signed-in/openrouter?${query}`, headers);
    const ok = await back("state=made-here&code=c");
    expect([ok.status, ok.headers.get("set-cookie")]).toEqual([200, null]);
    expect(await ok.text()).toContain("You can go back to Warpcore.");
    expect((await back("state=guess&code=c")).status).toBe(400);
    expect((await back("state=made-here")).status).toBe(400);
    // The person's browser is told why. The app's own window, which has no Back button, gets a way out too.
    const failed = async (headers = {}) => (await back("state=refused&code=c", headers)).text();
    expect(await failed()).toContain("Linear said no.");
    expect(await failed()).not.toContain("Back to Settings");
    expect(await failed({ cookie })).toContain("Back to Settings");
    expect((await back("state=made-here&code=c", { host: "evil.test:8931" })).status).toBe(403);
  });

  it("trades the key for a cookie scripts can't read, once it's right", async () => {
    const res = await send(`/open?key=${key}`);
    expect([res.status, res.headers.get("location")]).toEqual([302, "/"]);
    expect(res.headers.get("set-cookie")).toBe(`${cookie}; Path=/; HttpOnly; SameSite=Lax`);
    const wrong = await send("/open?key=guess");
    expect([wrong.status, wrong.headers.get("set-cookie")]).toEqual([403, null]);
  });

  it("holds live editing to the same checks", async () => {
    const who = (headers: Record<string, string>) => {
      const sent = { host: here, ...headers };
      door.admit(sent);
      return identifyUpgrade({ headers: sent }, { verify: door.verify });
    };
    expect(await who({ cookie })).toEqual(LOCAL_IDENTITY);
    expect(await who({})).toBeNull();
    expect(await who({ [ACCESS_HEADER]: key })).toBeNull();
    expect(await who({ cookie, host: "evil.test" })).toBeNull();
    expect(await who({ cookie, origin: "http://127.0.0.1:3000" })).toBeNull();
  });
});

describe("the web app's files", () => {
  it("answers a place in the app with the page, told where artifacts run", async () => {
    for (const path of ["/", "/c/123", "/index.html"]) {
      const res = await send(path);
      expect([res.status, res.headers.get("cache-control")]).toEqual([200, "no-cache"]);
      expect(await res.text()).toMatch(/content="http:\/\/127\.0\.0\.1:\d+"/);
    }
  });

  it("keeps hashed files for good and asks again for the rest", async () => {
    expect((await send("/assets/app-1.js")).headers.get("cache-control")).toContain("immutable");
    expect((await send("/build.json")).headers.get("cache-control")).toBe("no-cache");
  });

  it("never reads a missing file, or one outside the folder, as a page", async () => {
    for (const path of ["/assets/gone.js", "/..%2fsecret.json", "/%2e%2e/secret.json", "/..%5csecret.json"]) {
      const res = await send(path);
      expect([path, res.status, await res.text()]).toEqual([path, 404, ""]);
    }
  });
});

describe("the database's folder", () => {
  it("has one holder at a time, and the next one waits", async () => {
    const folder = join(dir, "db");
    const first = await holdFolder(folder);
    await expect(holdFolder(folder, 0)).rejects.toThrow("already running");
    const next = holdFolder(folder);
    first.release();
    (await next).release();
  });
});

describe("the setting", () => {
  const base = { DATABASE_URL: "pglite:/tmp/x", WARPCORE_LOCAL_KEY: key };

  it("makes this person the owner, at this address", () => {
    const config = loadConfig({ ...base, PORT: "8931" });
    expect(config.access).toEqual({ localKey: key });
    expect(config.updates.owners).toEqual([LOCAL_IDENTITY.email]);
    expect(config.monitor.appUrl).toBe(`http://${here}`);
  });

  it.each([
    ["the network", { HOST: "0.0.0.0" }],
    ["no check at all", { WARPCORE_DEV_NO_AUTH: "1" }],
    ["Cloudflare Access", { CF_ACCESS_TEAM: "t", CF_ACCESS_AUD: "a" }],
    ["a short key", { WARPCORE_LOCAL_KEY: "short" }],
  ])("refuses to mix with %s", (_name, extra) => {
    expect(() => loadConfig({ ...base, ...extra })).toThrow();
  });
});
