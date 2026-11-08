import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MonitorHold, releaseHold } from "./monitor-hold";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const hold = { kind: "monitor" as const, issueId: "MON-0007", code: "BND-001", title: "Secret in a log", triage: "claude://claude.ai/new?q=Triage%20MON-0007", resumable: true };

describe("MonitorHold", () => {
  it("shows the shield, the code and the line, with Triage and Go on", () => {
    const onGoOn = vi.fn();
    render(<MonitorHold hold={hold} busy={false} onGoOn={onGoOn} />);
    expect(screen.getByRole("img", { name: "Paused by the monitor" })).toBeTruthy();
    expect(screen.getByText("BND-001")).toBeTruthy();
    expect(screen.getByText("Secret in a log")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Go on" }));
    expect(onGoOn).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Triage" })).toBeTruthy();
  });

  it("offers no Go on once its run was stopped", () => {
    render(<MonitorHold hold={{ ...hold, resumable: false }} busy={false} onGoOn={() => {}} />);
    expect(screen.queryByRole("button", { name: "Go on" })).toBeNull();
  });

  it("says why Go on didn't go through", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ error: { code: "conflict", message: "It has already moved on." } }), { status: 409 }));
    await expect(releaseHold("t1")).rejects.toThrow("It has already moved on.");
  });
});
