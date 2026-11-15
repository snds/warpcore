import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MonitorHold, releaseHold, TRIAGE_WHERE } from "./monitor-hold";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const hold = { kind: "monitor" as const, issueId: "MON-0007", code: "BND-001", title: "Secret in a log", triage: "claude://claude.ai/new?q=Triage%20MON-0007", resumable: true };

describe("MonitorHold (Warpcore U-14)", () => {
  it("is a needs-you block titled with the rule and the issue, saying where Triage opens", () => {
    render(<MonitorHold hold={hold} busy={false} onGoOn={() => {}} />);
    const block = screen.getByRole("region", { name: "Monitor // BND-001 // MON-0007" });
    expect(block).toHaveAttribute("data-slot", "needs-you");
    expect(block.textContent).toContain("Secret in a log");
    expect(block.textContent).toContain(TRIAGE_WHERE);
  });

  it("makes Triage the solid action and Go on the quiet one", () => {
    const onGoOn = vi.fn();
    render(<MonitorHold hold={hold} busy={false} onGoOn={onGoOn} />);
    expect(screen.getByRole("button", { name: "Triage" })).toHaveAttribute("data-variant", "needs-you");
    const goOn = screen.getByRole("button", { name: "Go on" });
    expect(goOn).toHaveAttribute("data-variant", "needs-you-text");
    fireEvent.click(goOn);
    expect(onGoOn).toHaveBeenCalledOnce();
  });

  it("offers Go on only when the hold can be let go", () => {
    render(<MonitorHold hold={{ ...hold, resumable: false }} busy={false} onGoOn={() => {}} />);
    expect(screen.queryByRole("button", { name: "Go on" })).toBeNull();
    expect(screen.getByRole("button", { name: "Triage" })).toBeTruthy();
  });

  it("keeps Go on's word while it works", () => {
    render(<MonitorHold hold={hold} busy onGoOn={() => {}} />);
    expect(screen.getByRole("button", { name: "Go on" })).toHaveAttribute("aria-busy", "true");
  });

  it("says why Go on didn't go through", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ error: { code: "conflict", message: "It has already moved on." } }), { status: 409 }));
    await expect(releaseHold("t1")).rejects.toThrow("It has already moved on.");
  });
});
