import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AutomationRun, ConnectorView, Project, TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { HomeBoard } from "./home-board";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const run = (over: Partial<AutomationRun> = {}): AutomationRun => ({
  id: "00000000-0000-4000-8000-0000000000a1",
  automationId: "00000000-0000-4000-8000-0000000000b1",
  kind: "reminder",
  title: "Check the chili",
  outcome: "reminded",
  message: "Check the chili",
  at: "2026-11-27T17:00:00.000Z",
  sessionId: null,
  taskId: null,
  seenAt: null,
  ...over,
});

const project: Project = {
  id: "00000000-0000-4000-8000-0000000000c1",
  name: "Warpcore",
  folder: "warpcore",
  unsorted: false,
  partition: "personal",
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  archived: false,
} as Project;

describe("Home's reminders (TH.6)", () => {
  it("shows a reminder that went off under Needs you, with Done", () => {
    const done = vi.fn();
    render(<HomeBoard tasks={[]} projects={[]} reminders={[run()]} onReminderDone={done} />);
    const needs = screen.getByRole("list", { name: "Needs you" });
    expect(within(needs).getByText("Check the chili")).toBeTruthy();
    fireEvent.click(within(needs).getByRole("button", { name: "Done: Check the chili" }));
    expect(done).toHaveBeenCalledWith(run().id);
  });

  it("a check-in that asked opens its chat, and Open clears it", () => {
    const done = vi.fn();
    const sessionId = "00000000-0000-4000-8000-0000000000d1";
    render(<HomeBoard tasks={[]} projects={[]} reminders={[run({ outcome: "asked", message: "What needs me today?", sessionId })]} onReminderDone={done} />);
    const open = screen.getByRole("link", { name: "Open: What needs me today?" });
    expect(open.getAttribute("href")).toBe(`/c/${sessionId}`);
    expect(screen.getByText(/^Check-in/)).toBeTruthy();
    fireEvent.click(open);
    expect(done).toHaveBeenCalled();
  });

  it("a scheduled task waiting for an OK offers Approve", async () => {
    const approve = vi.spyOn(api, "approveAutomation").mockResolvedValue({} as never);
    const done = vi.fn();
    render(<HomeBoard tasks={[]} projects={[]} reminders={[run({ kind: "task", outcome: "needs_approval", title: "Weekly dependency check" })]} onReminderDone={done} />);
    fireEvent.click(screen.getByRole("button", { name: "Approve: Weekly dependency check" }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(approve).toHaveBeenCalledWith(run().automationId);
  });

  it("an OK that didn't go through says so and offers Try again", async () => {
    vi.spyOn(api, "approveAutomation").mockRejectedValue(new Error("offline"));
    const done = vi.fn();
    render(<HomeBoard tasks={[]} projects={[]} reminders={[run({ kind: "task", outcome: "needs_approval", title: "Weekly dependency check" })]} onReminderDone={done} />);
    fireEvent.click(screen.getByRole("button", { name: "Approve: Weekly dependency check" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Try again: Weekly dependency check" })).toBeTruthy());
    expect(screen.getByText(/your OK didn't go through/)).toBeTruthy();
    expect(done).not.toHaveBeenCalled();
  });

  it("a scheduled task that started opens its task", () => {
    const taskId = "00000000-0000-4000-8000-0000000000e1";
    render(<HomeBoard tasks={[]} projects={[]} reminders={[run({ kind: "task", outcome: "started", message: "Update deps", taskId })]} />);
    expect(screen.getByRole("link", { name: "Open: Update deps" }).getAttribute("href")).toBe(`/tasks/${taskId}`);
  });

  it("says when a run failed", () => {
    render(<HomeBoard tasks={[]} projects={[]} reminders={[run({ outcome: "failed", message: "It couldn't run." })]} />);
    expect(screen.getByText(/Check the chili couldn't run/)).toBeTruthy();
  });

  it("lists reminders under Needs you, in one rounded group", () => {
    render(<HomeBoard tasks={[]} projects={[]} reminders={[run(), run({ id: "00000000-0000-4000-8000-0000000000a2" })]} />);
    expect(within(screen.getByRole("list", { name: "Needs you" })).getAllByRole("listitem")).toHaveLength(2);
  });

  it("shows nothing extra when nothing went off", () => {
    render(<HomeBoard tasks={[]} projects={[]} />);
    expect(screen.getByText("Nothing needs you")).toBeTruthy();
  });
});

const doneTask = {
  id: "22222222-2222-4222-8222-222222222201",
  sessionId: "11111111-1111-4111-8111-111111111111",
  projectId: null,
  engine: "claude-code",
  sessionTitle: "Untitled chat",
  title: "Check the chili in the morning",
  instructions: "Check the chili",
  plan: ["Check the chili"],
  state: "done",
  stopping: false,
  progress: null,
  stepsDone: 1,
  alias: "coding",
  policy: "auto",
  urgent: false,
  doneWhen: null,
  autonomy: "ask",
  gaming: null,
  spendCapUsd: 2,
  spentUsd: null,
  repo: null,
  projectTag: null,
  waiting: null,
  outcome: null,
  resolution: null,
  resultUrl: null,
  context: null,
  elapsedMs: null,
  createdAt: "2026-11-27T17:00:00.000Z",
  updatedAt: "2026-11-27T17:00:00.000Z",
} as unknown as TaskView;

describe("Home with only Done work (Sean, 2026-11-29)", () => {
  it("still offers the ways to start, with Done folded under them", () => {
    render(<HomeBoard tasks={[doneTask]} projects={[]} />);
    expect(screen.getByText("Nothing needs you")).toBeTruthy();
    expect(screen.getByRole("list", { name: "Try" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Done/ })).toBeTruthy();
  });

  it("a Done row's menu offers Open, Open chat and Delete; Delete asks first", async () => {
    render(<HomeBoard tasks={[doneTask]} projects={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /^Done/ }));
    const row = within(screen.getByRole("list", { name: "Done" })).getByRole("listitem");
    fireEvent.contextMenu(within(row).getByRole("link", { name: /Check the chili/ }));
    expect(await screen.findByRole("menuitem", { name: "Open" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Open chat" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(await screen.findByRole("alertdialog", { name: "Delete this task?" }).catch(() => screen.findByRole("dialog", { name: "Delete this task?" }))).toBeTruthy();
  });
});

describe("a connector's sign-in running out (Sean, 2026-12-22)", () => {
  const linear: ConnectorView = { id: "linear", name: "Linear", usedBy: "Task status mirror", state: "expiring", expiresAt: "2026-12-25T00:00:00.000Z", daysLeft: 3, source: "synapse", canConnect: true };

  it("is one row under Needs you, with Reconnect and Not now", async () => {
    const later = vi.fn();
    render(<HomeBoard tasks={[]} projects={[]} connector={linear} onConnectorLater={later} />);
    const needs = within(screen.getByRole("list", { name: "Needs you" }));
    expect(await needs.findByText("Linear's sign-in runs out in 3 days")).toBeTruthy();
    expect(needs.getByRole("link", { name: "Reconnect: Linear" }).getAttribute("href")).toBe("/settings/connectors");
    fireEvent.click(needs.getByRole("button", { name: /^Not now/ }));
    expect(later).toHaveBeenCalled();
  });

  it("can't be put off once it has run out, and only opens where this person can't reconnect it", async () => {
    render(<HomeBoard tasks={[]} projects={[]} connector={{ ...linear, state: "needs_signin", daysLeft: 0, canConnect: false }} />);
    expect(await screen.findByRole("link", { name: "Open: Linear" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Not now/ })).toBeNull();
  });
});
