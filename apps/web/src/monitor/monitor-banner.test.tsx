import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MonitorAttention } from "@warpcore/contracts";
import { MonitorNotice, MonitorProvider } from "./monitor-banner";
import { rowTime } from "../shell/format";

const TASK = "11111111-1111-4111-8111-111111111111";
const SESSION = "22222222-2222-4222-8222-222222222222";
const NOW = new Date().toISOString();
const SEEN: MonitorAttention = {
  paused: [{ taskId: TASK, sessionId: SESSION, issueId: "MON-0007", code: "BND-001", title: "Secret in a log", triage: "claude://claude.ai/new?q=Triage%20MON-0007", resumable: true }],
  flagged: [
    { issueId: "MON-0007", code: "BND-001", title: "Secret in a log", severity: "urgent", sessions: 1, lastSeen: NOW, triage: "claude://claude.ai/new?q=Triage%20MON-0007", triageOpenedAt: null },
    { issueId: "MON-0009", code: "PATH-002", title: "Harness path keeps missing", severity: "next_review", sessions: 3, lastSeen: NOW, triage: "claude://claude.ai/new?q=Triage%20MON-0009", triageOpenedAt: NOW },
  ],
};

let calls: string[];
function answer(seen: MonitorAttention | null) {
  calls = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    calls.push(`${init?.method ?? "GET"} ${url}`);
    if (url === "/api/monitor/attention") return seen ? new Response(JSON.stringify(seen)) : new Response("{}", { status: 404 });
    return new Response(JSON.stringify({ opened: true }));
  });
}

const show = (compact = false) =>
  render(
    <MonitorProvider>
      <MonitorNotice compact={compact} />
    </MonitorProvider>,
  );

const assign = vi.fn();
beforeEach(() => {
  vi.stubGlobal("location", { ...window.location, assign });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  assign.mockReset();
});

describe("MonitorNotice", () => {
  it("shows nothing when the monitor has nothing, or isn't there", async () => {
    answer({ paused: [], flagged: [] });
    const { container } = show();
    await waitFor(() => expect(calls).toContain("GET /api/monitor/attention"));
    expect(container.querySelector("[data-monitor-banner]")).toBeNull();
    cleanup();
    answer(null);
    const second = show();
    await waitFor(() => expect(calls).toContain("GET /api/monitor/attention"));
    expect(second.container.querySelector("[data-monitor-banner]")).toBeNull();
  });

  it("shows counts, not sentences, in the warning tone while something is paused, and opens the review", async () => {
    answer(SEEN);
    show();
    const banner = await screen.findByRole("status");
    expect(banner.textContent).toContain("Monitor");
    expect(banner.textContent).toContain("1 paused · 2 flagged");
    expect(banner.getAttribute("data-tone")).toBe("warning");
    fireEvent.click(within(banner).getByRole("button", { name: "Review" }));
    const review = await screen.findByRole("dialog", { name: "Monitor" });
    expect(review.textContent).toContain("Monitor · 1 paused · 2 flagged");
    const paused = within(review).getByRole("list", { name: "Paused" });
    expect(within(paused).getByText("BND-001 · MON-0007")).toBeTruthy();
    const flagged = within(review).getByRole("list", { name: "Flagged" });
    expect(within(flagged).getByText("Urgent")).toBeTruthy();
    expect(within(flagged).getByText("Next review")).toBeTruthy();
    expect(flagged.textContent).toContain(`PATH-002 · 3 sessions · ${rowTime(NOW)}`);
    // Triage names its row's code; one whose session was opened says so, with its check.
    expect(within(paused).getByRole("button", { name: "Triage BND-001" })).toBeTruthy();
    expect(within(flagged).getByRole("button", { name: "Triage PATH-002, opened" })).toBeTruthy();
    expect(review.textContent).toContain("Triage opens Claude Desktop, with the prompt filled in.");
    // No primary: Triage leaves the app.
    expect(review.querySelector('[data-variant="default"][data-slot="button"]')).toBeNull();
  });

  it("opens a triage session in Desktop, tells the monitor, and marks it opened", async () => {
    answer(SEEN);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Review" }));
    const flagged = within(await screen.findByRole("dialog", { name: "Monitor" })).getByRole("list", { name: "Flagged" });
    fireEvent.click(within(flagged).getByRole("button", { name: "Triage BND-001" }));
    expect(assign).toHaveBeenCalledWith("claude://claude.ai/new?q=Triage%20MON-0007");
    expect(calls).toContain("POST /api/monitor/issues/MON-0007/triage/opened");
    expect(within(flagged).getByRole("button", { name: "Triage BND-001, opened" })).toBeTruthy();
  });

  it("goes to a paused task, at the task's own address", async () => {
    answer(SEEN);
    const push = vi.spyOn(window.history, "pushState");
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Review" }));
    const paused = within(await screen.findByRole("dialog", { name: "Monitor" })).getByRole("list", { name: "Paused" });
    fireEvent.click(within(paused).getByRole("button", { name: "Secret in a log" }));
    expect(push).toHaveBeenCalledWith(expect.anything(), "", `/tasks/${TASK}`);
    push.mockRestore();
  });

  it("stays out of the way after Not now, until something new turns up", async () => {
    answer(SEEN);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("stays off the page for a flag that can wait for the next review, like a fallback model", async () => {
    answer({ paused: [], flagged: [SEEN.flagged[1]!] });
    const { container } = show();
    await waitFor(() => expect(calls).toContain("GET /api/monitor/attention"));
    expect(container.querySelector("[data-monitor-banner]")).toBeNull();
  });

  it("shows for an urgent flag alone, compact when asked", async () => {
    answer({ paused: [], flagged: [SEEN.flagged[0]!] });
    show(true);
    const banner = await screen.findByRole("status");
    expect(banner.textContent).toContain("1 flagged");
    expect(banner.textContent).not.toContain("paused");
    expect(banner.getAttribute("data-size")).toBe("compact");
  });
});
