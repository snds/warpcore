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
    expect(await (await connectorRoutes(null).request("/")).json()).toEqual({ connectors: [] });
  });
});
