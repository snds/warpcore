import { describe, expect, it } from "vitest";
import { createApp } from "./app";
import { ACCESS_HEADER, type AccessVerifier } from "./access";
import { ROUTES } from "./route-inventory";

/**
 * T0.5 (TS1) and T0.8 (TS2). The app is built with every optional part switched on, so every
 * route registers. Each part is a stub that throws if it's used: a request that reaches one has
 * got past the check it should have stopped at.
 */
const stub = (name: string): any =>
  new Proxy(() => {}, {
    get: (_t, key) => (key === "then" ? undefined : stub(`${name}.${String(key)}`)),
    apply: () => {
      throw new Error(`${name} was called`);
    },
  });

/** The app itself tells the runner where a chat's work reports, and where its agents get their apps, as it starts. */
const runner = new Proxy(stub("tasks.runner"), { get: (it, key) => (key === "tellChats" || key === "equip" ? () => undefined : it[key]) });

/** A token is the viewer's id; "forged" is refused as Access would refuse a bad signature. */
const verify: AccessVerifier = async (token) => {
  if (token === "forged") throw new Error("bad signature");
  return { email: `${token}@example.com`, sub: token };
};
const isOwner = (who: { sub: string }) => who.sub === "owner";

function fullApp() {
  return createApp(
    { verify },
    stub("sessions"),
    stub("gateway"),
    stub("providers"),
    stub("docs"),
    undefined,
    stub("sources"),
    { store: stub("tasks.store"), runner, workspace: stub("workspace") },
    { service: stub("monitor"), ledger: stub("ledger"), pauser: stub("pauser"), appUrl: "https://warpcore.example", workLedger: stub("workLedger"), weekly: stub("weekly") },
    stub("caps"),
    { service: stub("updates"), isOwner },
    { isOwner, appUrl: "https://warpcore.example" },
    stub("projects"),
    stub("continuing"),
    stub("brains"),
    stub("automations"),
    null,
    {},
    null,
    null,
    stub("imports"),
    null,
    null,
    null,
    stub("thisComputer"),
    stub("push"),
    stub("tray"),
    { copies: stub("copies"), busy: () => false },
    false,
    null,
    null,
    null,
    // The app asks it for its tools and what a restart left, as it starts.
    new Proxy(stub("threads"), { get: (it, key) => (key === "tools" ? [] : key === "startWith" ? () => undefined : key === "recover" ? async () => [] : it[key]) }),
    null,
    null,
    stub("lessons"),
    null,
    stub("comments"),
    stub("choices"),
  );
}

const app = fullApp();
const registered = app.routes.filter((r) => r.method !== "ALL").map((r) => `${r.method} ${r.path}`);
const fill = (path: string) => path.replace(/:[A-Za-z]+/g, "00000000-0000-4000-8000-000000000000");
const call = (key: string, token?: string) => {
  const [method, path] = key.split(" ") as [string, string];
  return app.request(fill(path), {
    method,
    headers: { "content-type": "application/json", ...(token ? { [ACCESS_HEADER]: token } : {}) },
    ...(method === "GET" ? {} : { body: "{}" }),
  });
};

describe("route inventory (TS1)", () => {
  it("lists exactly the routes the app registers", () => {
    expect([...new Set(registered)].sort()).toEqual(Object.keys(ROUTES).sort());
  });

  it("registers each route once", () => {
    expect(registered.length).toBe(new Set(registered).size);
  });

  it("names its own test for every open route", () => {
    for (const [key, rule] of Object.entries(ROUTES)) {
      if (rule.who === "open") expect(rule.test, key).toMatch(/\.test\.ts › /);
    }
  });

  for (const [key, rule] of Object.entries(ROUTES)) {
    if (rule.who === "open") continue;
    it(`refuses ${key} with no token and with a forged one`, async () => {
      expect((await call(key)).status).toBe(401);
      expect((await call(key, "forged")).status).toBe(401);
    });
  }
});

describe("owner routes (TS2)", () => {
  for (const [key, rule] of Object.entries(ROUTES)) {
    if (rule.who !== "owner") continue;
    it(`stops a signed-in non-owner at ${key}`, async () => {
      const res = await call(key, "guest");
      expect(res.status).toBe(rule.nonOwner);
      if (rule.nonOwner === 302) expect(res.headers.get("location")).toContain("signin=failed");
    });
  }
});
