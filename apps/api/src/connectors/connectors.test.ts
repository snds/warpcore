import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { linearView } from "./routes";
import { connectorRoutes } from "./routes";

const NOW = Date.parse("2026-11-28T00:00:00Z");

describe("audit G1: Linear's sign-in, as Settings shows it", () => {
  it("is connected, running out within a week, or needs a sign-in", () => {
    expect(linearView({ signedIn: true, expiresAt: "2026-12-25T00:00:00Z" }, NOW)).toMatchObject({ state: "connected", daysLeft: 27 });
    expect(linearView({ signedIn: true, expiresAt: "2026-12-03T00:00:00Z" }, NOW)).toMatchObject({ state: "expiring", daysLeft: 5 });
    expect(linearView({ signedIn: true, expiresAt: "2026-11-27T00:00:00Z" }, NOW)).toMatchObject({ state: "needs_signin", daysLeft: 0 });
    expect(linearView({ signedIn: false, expiresAt: null }, NOW)).toMatchObject({ state: "needs_signin" });
    expect(linearView({ signedIn: true, expiresAt: null }, NOW)).toMatchObject({ state: "connected", daysLeft: null });
    expect(linearView(null, NOW)).toMatchObject({ state: "unknown" });
  });

  it("says unknown when Synapse can't answer, and lists nothing without Linear", async () => {
    const failing = connectorRoutes({ signin: () => Promise.reject(new Error("locked")) } as never);
    expect(await (await failing.request("/")).json()).toMatchObject({ connectors: [{ id: "linear", state: "unknown" }] });
    expect(await (await connectorRoutes(null).request("/")).json()).toEqual({ connectors: [], apps: [], github: false });
  });
});

describe("G3: connecting Linear in Warpcore", () => {
  const hub = (connect: unknown = async () => undefined) =>
    ({ signin: async () => ({ signedIn: true, expiresAt: null }), source: async () => "warpcore", owners: () => [], connect, disconnect: async () => undefined }) as never;
  const as = (routes: ReturnType<typeof connectorRoutes>) => {
    const app = new Hono<{ Variables: { identity: { email: string; sub: string } } }>();
    app.use("*", async (c, next) => (c.set("identity", { email: "sean@example.com", sub: "sean" }), next()));
    app.route("/", routes);
    return app;
  };
  const body = JSON.stringify({ clientId: "c", clientSecret: "s", teamKey: "ENG" });

  it("says whose sign-in it is, and only owners connect or disconnect", async () => {
    const owner = as(connectorRoutes(hub(), () => true));
    expect(await (await owner.request("/")).json()).toMatchObject({ connectors: [{ id: "linear", source: "warpcore", canConnect: true }] });
    expect((await owner.request("/linear", { method: "POST", body })).status).toBe(200);
    expect((await owner.request("/linear", { method: "DELETE" })).status).toBe(200);
    const other = as(connectorRoutes(hub(), () => false));
    expect((await other.request("/linear", { method: "POST", body })).status).toBe(403);
    expect(await (await other.request("/")).json()).toMatchObject({ connectors: [{ canConnect: false }] });
  });

  it("passes on Linear's refusal in plain words, and needs SOURCES_KEY to keep a secret", async () => {
    const refusing = as(connectorRoutes(hub(async () => Promise.reject(new Error("Linear refused the sign-in (401: invalid_client)."))), () => true));
    const r = await refusing.request("/linear", { method: "POST", body });
    expect(r.status).toBe(422);
    expect(await r.json()).toMatchObject({ error: { message: /invalid_client/ } });
    expect((await as(connectorRoutes(hub(null), () => true)).request("/linear", { method: "POST", body })).status).toBe(409);
  });
});
