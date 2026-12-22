import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConnectorView } from "@warpcore/contracts";
import { expiryWords, useConnectorExpiry } from "./connector-expiry";

const linear = (over: Partial<ConnectorView>): ConnectorView => ({ id: "linear", name: "Linear", usedBy: "Task status mirror", state: "connected", expiresAt: null, daysLeft: null, source: "synapse", canConnect: false, ...over });
const answer = (connectors: ConnectorView[]) =>
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ connectors }), { status: 200, headers: { "content-type": "application/json" } }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("audit G1: a connector's sign-in running out", () => {
  it("says how long is left, or that it has stopped", () => {
    expect(expiryWords(linear({ state: "expiring", daysLeft: 5 }))).toBe("Linear's sign-in runs out in 5 days.");
    expect(expiryWords(linear({ state: "expiring", daysLeft: 1 }))).toBe("Linear's sign-in runs out tomorrow.");
    expect(expiryWords(linear({ state: "needs_signin" }))).toBe("Linear isn't signed in. Task status mirror has stopped.");
  });

  it("warns within the week, Not now puts it off for the day, and connected says nothing", async () => {
    answer([linear({ state: "expiring", daysLeft: 5 })]);
    const { result } = renderHook(() => useConnectorExpiry(true));
    await waitFor(() => expect(result.current.connector?.state).toBe("expiring"));
    act(() => result.current.notNow());
    expect(result.current.connector).toBeNull();
    vi.restoreAllMocks();
    answer([linear({})]);
    const fine = renderHook(() => useConnectorExpiry(true));
    await new Promise((r) => setTimeout(r, 0));
    expect(fine.result.current.connector).toBeNull();
  });

  it("says nothing about a sign-in nobody here has needed yet", async () => {
    const asked = answer([linear({ state: "needs_signin", inUse: false })]);
    const { result } = renderHook(() => useConnectorExpiry(true));
    await waitFor(() => expect(asked).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(result.current.connector).toBeNull();
  });
});
