import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MonitorAttention } from "@warpcore/contracts";
import { ConversationPanelProvider, type ConversationPanelState } from "../shell/list-panel";
import { MonitorBanner } from "./monitor-banner";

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

function show(panel: Partial<ConversationPanelState> = {}) {
  const base = { placement: "sheet", open: false, setOpen: () => {}, docId: null, setDocId: () => {}, showDoc: () => {}, pendingDoc: null, clearPendingDoc: () => {}, taskId: null, setTaskId: () => {}, showTask: () => {}, pendingTask: null, clearPendingTask: () => {}, viewer: null } as ConversationPanelState;
  return render(
    <ConversationPanelProvider value={{ ...base, ...panel }}>
      <MonitorBanner />
    </ConversationPanelProvider>,
  );
}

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

describe("MonitorBanner", () => {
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

  it("shows counts, not sentences, and opens the sheet", async () => {
    answer(SEEN);
    show();
    const banner = await screen.findByRole("status");
    expect(within(banner).getByLabelText("1 paused")).toBeTruthy();
    expect(within(banner).getByLabelText("2 flagged")).toBeTruthy();
    fireEvent.click(within(banner).getByRole("button", { name: "Review" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("list", { name: "Paused" })).toBeTruthy();
    const flagged = within(sheet).getByRole("list", { name: "Flagged" });
    expect(within(flagged).getByLabelText("Urgent")).toBeTruthy();
    expect(within(flagged).getByLabelText("Next review")).toBeTruthy();
    // A triage session already opened shows its check.
    expect(within(flagged).getByRole("button", { name: "Triage, opened" })).toBeTruthy();
  });

  it("opens a triage session in Desktop and tells the monitor", async () => {
    answer(SEEN);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Review" }));
    const flagged = within(await screen.findByRole("dialog")).getByRole("list", { name: "Flagged" });
    fireEvent.click(within(flagged).getAllByRole("button", { name: "Triage" })[0]!);
    expect(assign).toHaveBeenCalledWith("claude://claude.ai/new?q=Triage%20MON-0007");
    expect(calls).toContain("POST /api/monitor/issues/MON-0007/triage/opened");
  });

  it("goes to a paused task in its conversation", async () => {
    answer(SEEN);
    const showTask = vi.fn();
    show({ showTask });
    fireEvent.click(await screen.findByRole("button", { name: "Review" }));
    const paused = within(await screen.findByRole("dialog")).getByRole("list", { name: "Paused" });
    fireEvent.click(within(paused).getByText("Secret in a log"));
    expect(showTask).toHaveBeenCalledWith(SESSION, TASK);
  });

  it("stays out of the way after Not now, until something new turns up", async () => {
    answer(SEEN);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
