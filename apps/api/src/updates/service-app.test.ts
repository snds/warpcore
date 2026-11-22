import { describe, expect, it, vi } from "vitest";
import { createServiceAppClient, createServiceAppUpdates, internalUpdateRoutes, statusOf, type EngineStatus } from "./service-app";
import { UpdateRefused } from "./service";

const TOKEN = "t".repeat(40);
const engine = (over: Partial<EngineStatus> = {}): EngineStatus => ({
  app: "warpcore",
  state: "available",
  version: "0.1.0-main.20261120010203",
  offered: "0.1.0-main.20261121010203",
  downloaded: true,
  by_hand: false,
  previous: null,
  step: null,
  blockers: [],
  supervisor_offered: null,
  error: null,
  off: null,
  checked: 1_763_600_000,
  policy: { auto_check: true, mode: "manual" },
  history: [],
  ...over,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A service app that answers with `state`, and records every call. */
function fakeServiceApp(state: () => EngineStatus) {
  const calls: { method: string; url: string; auth: string | null; body: string }[] = [];
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({ method: init?.method ?? "GET", url: String(url), auth: headers.get("authorization"), body: String(init?.body ?? "") });
    return json(state());
  });
  return { calls, client: createServiceAppClient({ url: "http://server:7490/", token: TOKEN, fetchFn: fetchFn as typeof fetch }) };
}

describe("Settings → Updates through the service app", () => {
  it("shows a downloaded release as ready to install, and the choice of when", () => {
    const st = statusOf(engine({ policy: { auto_check: true, mode: "window", from: "03:00", to: "05:00" } }), "/src");
    expect(st.state).toBe("available");
    expect(st.install).toEqual({ kind: "service-app" });
    expect(st.serviceApp).toEqual({ downloaded: true, previous: null, mode: { mode: "window", from: "03:00", to: "05:00" }, serviceAppOffered: null });
    expect(st.canReload).toBe(false);
  });

  it("keeps a by-hand release to the command, and says when there's nothing to update", () => {
    const st = statusOf(engine({ by_hand: true }), "/mnt/user/appdata/warpcore/src");
    expect(st.install).toMatchObject({ kind: "command", reason: "by-hand" });
    expect(st.byHand).toBe(true);
    const none = statusOf(engine({ state: "not_installed", offered: null }), "/src");
    expect(none.enabled).toBe(false);
    expect(none.off).toMatch(/no Warpcore containers/);
  });

  it("names tasks it waits for, and the backup taken before each update", () => {
    const st = statusOf(
      engine({
        state: "waiting",
        blockers: ["Fix the login page"],
        history: [
          { at: 1_763_600_000, from: "a", to: "b", result: "updated", backup: "2026-11-20T120000Z", automatic: true, error: null },
          { at: 1_763_500_000, from: "b", to: "a", result: "rollback", backup: null, automatic: false, error: null },
          { at: 1_763_400_000, from: "a", to: "b", result: "rolled_back", backup: "2026-11-18T120000Z", automatic: false, error: "b didn't start well: the self-test failed" },
        ],
      }),
      "/src",
    );
    expect(st.state).toBe("waiting");
    expect(st.blockers).toEqual([{ id: "0", title: "Fix the login page" }]);
    expect(st.history.map((r) => [r.kind, r.ok, r.backup, r.automatic])).toEqual([
      ["update", true, "2026-11-20T120000Z", true],
      ["rollback", true, null, false],
      ["update", false, "2026-11-18T120000Z", false],
    ]);
  });

  it("sends each choice to the service app with its token, and reads the status without one", async () => {
    const app = fakeServiceApp(() => engine());
    const updates = createServiceAppUpdates({ client: app.client, srcDir: "/src" });
    await updates.status();
    await updates.check();
    await updates.update();
    await updates.rollback();
    await updates.setMode({ mode: "nothing_lost" });
    await updates.setAutoCheck(false);
    expect(app.calls.map((c) => `${c.method} ${c.url.replace("http://server:7490", "")} ${c.auth ? "token" : "-"}`)).toEqual([
      "GET /v1/status -",
      "POST /v1/check token",
      "POST /v1/update token",
      "POST /v1/rollback token",
      "GET /v1/status -",
      "PUT /v1/policy token",
      "GET /v1/status -",
      "PUT /v1/policy token",
    ]);
    expect(JSON.parse(app.calls[5]!.body)).toEqual({ auto_check: true, mode: "nothing_lost" });
    expect(JSON.parse(app.calls[7]!.body)).toEqual({ auto_check: false, mode: "manual" });
    expect(app.calls[1]!.auth).toBe(`Bearer ${TOKEN}`);
    await expect(updates.reload()).rejects.toBeInstanceOf(UpdateRefused);
  });

  it("says plainly when the service app doesn't answer, and passes on its refusals", async () => {
    const down = createServiceAppUpdates({
      client: createServiceAppClient({ url: "http://server:7490", token: TOKEN, fetchFn: (async () => Promise.reject(new Error("ECONNREFUSED"))) as typeof fetch }),
      srcDir: "/src",
    });
    const st = await down.status();
    expect(st.enabled).toBe(false);
    expect(st.off).toMatch(/doesn't answer/);
    const refusing = createServiceAppUpdates({
      client: createServiceAppClient({ url: "http://server:7490", token: TOKEN, fetchFn: (async () => json({ error: "an update is already running" }, 409)) as typeof fetch }),
      srcDir: "/src",
    });
    await expect(refusing.update()).rejects.toThrow("an update is already running");
  });

  it("holds new tasks while an update runs, through this API's own restart", async () => {
    let state: EngineStatus["state"] = "updating";
    const app = fakeServiceApp(() => engine({ state }));
    const hold = vi.fn();
    const updates = createServiceAppUpdates({ client: app.client, srcDir: "/src", tasks: { holdingVms: async () => [], hold }, followMs: 5 });
    const stop = await updates.start();
    expect(hold).toHaveBeenLastCalledWith(true);
    state = "updated";
    await vi.waitFor(() => expect(hold).toHaveBeenLastCalledWith(false));
    stop();
  });
});

describe("the service app's calls into Warpcore", () => {
  const tasks = { holdingVms: vi.fn(async () => [{ id: "t1", title: "Fix the login page" }]), hold: vi.fn() };
  const app = internalUpdateRoutes({ token: TOKEN, tasks });

  it("answer only with its token", async () => {
    for (const auth of [undefined, "Bearer nope", `Bearer ${TOKEN}x`, TOKEN]) {
      const res = await app.request("/internal/updates/blockers", { headers: auth ? { authorization: auth } : {} });
      expect(res.status).toBe(401);
    }
    expect(tasks.holdingVms).not.toHaveBeenCalled();
  });

  it("say which tasks hold a VM, and hold new ones", async () => {
    const res = await app.request("/internal/updates/blockers", { headers: { authorization: `Bearer ${TOKEN}` } });
    expect(await res.json()).toEqual({ blockers: ["Fix the login page"] });
    const held = await app.request("/internal/updates/hold", { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ hold: true }) });
    expect(held.status).toBe(200);
    expect(tasks.hold).toHaveBeenCalledWith(true);
    const bad = await app.request("/internal/updates/hold", { method: "POST", headers: { authorization: `Bearer ${TOKEN}` }, body: "yes" });
    expect(bad.status).toBe(400);
  });
});
