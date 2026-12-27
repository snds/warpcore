import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { loadConfig } from "./config";
import type { Gateway } from "./gateway";
import type { SessionStore } from "./sessions/store";
import { SECRET_SETTINGS, SECRET_SHAPED } from "./secret-settings";

/**
 * T0.7 (threat TS8), first slice: a planted canary in every secret setting must not come back
 * out through a config error, a log line or a reply. Still to come (IMPLEMENTATION_PLAN T0.7):
 * database rows, task VM disks and backups. The built bundles are checked by
 * `scripts/canary-bundle.mjs`.
 */
const CANARY = "canary-7f3a9c1e5b";
const canaryFor = (name: string) => `${CANARY}-${name.toLowerCase()}`;

const settingsInConfig = () =>
  [...readFileSync(new URL("./config.ts", import.meta.url), "utf8").matchAll(/^ {4}([A-Z][A-Z0-9_]+): z\./gm)].map((m) => m[1]!);

/** Every secret setting holding its canary, in a shape the config accepts. The local key is the sign-in: it allows no other. */
function plantedEnv(): Record<string, string> {
  const env: Record<string, string> = { GATEWAY_URL: "http://gateway.test", PROVIDER_ADMIN_URL: "http://admin.test", SANDBOX_URL: "http://sandbox.test" };
  for (const name of SECRET_SETTINGS) env[name] = canaryFor(name);
  env.DATABASE_URL = `postgres://warpcore:${canaryFor("DATABASE_URL")}@db.test/warpcore`;
  env.GATEWAY_KEYS = JSON.stringify({ chat: canaryFor("GATEWAY_KEYS") });
  env.MONITOR_HA_WEBHOOK_URL = `https://ha.test/api/webhook/${canaryFor("MONITOR_HA_WEBHOOK_URL")}`;
  return env;
}

let logged: string[] = [];
const capture = () => {
  logged = [];
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logged.push(args.map((a) => (a instanceof Error ? `${a.name}: ${a.message} ${a.stack ?? ""}` : typeof a === "string" ? a : JSON.stringify(a))).join(" "));
    });
  }
};
afterEach(() => vi.restoreAllMocks());

describe("secret settings (TS8)", () => {
  it("lists every secret-shaped setting in config.ts", () => {
    const secretShaped = settingsInConfig().filter((name) => SECRET_SHAPED.test(name));
    expect(secretShaped.length).toBeGreaterThan(5);
    expect(secretShaped.filter((name) => !(SECRET_SETTINGS as readonly string[]).includes(name))).toEqual([]);
  });

  it("lists only settings config.ts has", () => {
    const names = settingsInConfig();
    expect(SECRET_SETTINGS.filter((name) => !names.includes(name))).toEqual([]);
  });
});

describe("a planted canary stays in (TS8)", () => {
  it("is accepted by the config, so the planted values are really in use", () => {
    const config = loadConfig(plantedEnv(), () => "{}");
    expect(config.databaseUrl).toContain(CANARY);
  });

  it("never appears in a config error", () => {
    const bad = { ...plantedEnv(), GATEWAY_KEYS: `{"chat": "${canaryFor("GATEWAY_KEYS")}"`, MONITOR_HA_WEBHOOK_URL: `not a url ${CANARY}` };
    let message = "";
    try {
      loadConfig(bad, () => "{}");
    } catch (error) {
      message = error instanceof Error ? `${error.message} ${JSON.stringify(error)}` : String(error);
    }
    expect(message).not.toBe("");
    expect(message).not.toContain(CANARY);
  });

  it("never appears in a reply or a log line when a part fails while holding it", async () => {
    capture();
    // A database error's message can quote its connection string; a gateway error can quote a key.
    const leak = Object.assign(new Error(`connect to ${plantedEnv().DATABASE_URL} failed`), { code: "ECONNREFUSED" });
    const store = new Proxy({}, { get: () => async () => { throw leak; } }) as unknown as SessionStore;
    const gateway = { spend: async () => { throw new Error(`401 for key ${canaryFor("GATEWAY_KEYS")}`); }, aliases: () => [] } as unknown as Gateway;
    const app = createApp({ devNoAuth: true }, store, gateway);
    const bodies: string[] = [];
    for (const path of ["/api/sessions", "/api/spend", "/api/sessions/search?q=x"]) {
      const res = await app.request(path);
      expect(res.status).toBeGreaterThanOrEqual(400);
      bodies.push(await res.text());
    }
    expect(logged.length).toBeGreaterThan(0);
    expect(bodies.join("\n")).not.toContain(CANARY);
    expect(logged.join("\n")).not.toContain(CANARY);
  });
});
