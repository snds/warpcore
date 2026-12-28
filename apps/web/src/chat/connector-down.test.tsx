import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConnectorView } from "@warpcore/contracts";
import { ConnectorDown } from "./chat-docks";

const linear = (over: Partial<ConnectorView>): ConnectorView => ({ id: "linear", name: "Linear", usedBy: "Task status mirror", state: "connected", expiresAt: null, daysLeft: null, source: "synapse", canSignIn: false, canConnect: false, ...over });
const answer = (connectors: ConnectorView[]) =>
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ connectors }), { status: 200, headers: { "content-type": "application/json" } }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("failover: a connector that has stopped, in the chat", () => {
  it("shows one chip when its sign-in has run out", async () => {
    answer([linear({ state: "needs_signin" })]);
    render(<ConnectorDown />);
    expect(await screen.findByRole("button", { name: "Linear unavailable. How to reconnect" })).toBeTruthy();
  });

  it("says nothing while it is only running out", async () => {
    answer([linear({ state: "expiring", daysLeft: 3 })]);
    const { container } = render(<ConnectorDown />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.querySelector("[data-connector-down]")).toBeNull();
  });

  it("says nothing about a sign-in nobody here has needed yet", async () => {
    answer([linear({ state: "needs_signin", inUse: false })]);
    const { container } = render(<ConnectorDown />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.querySelector("[data-connector-down]")).toBeNull();
  });
});
