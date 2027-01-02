import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AutomationRun, Project, TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { HomeBoard } from "./home-board";

const draftNew = vi.hoisted(() => vi.fn());
vi.mock("../chat/conversation-state", async (actual) => ({ ...(await actual<object>()), useConversation: () => ({ draftNew }) }));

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
    expect(await screen.findByRole("alertdialog", { name: "Delete this work?" }).catch(() => screen.findByRole("dialog", { name: "Delete this work?" }))).toBeTruthy();
  });
});

describe("Review on Home", () => {
  const work = (over: Partial<TaskView> = {}) =>
    ({ id: "00000000-0000-4000-8000-0000000000e1", sessionId: "00000000-0000-4000-8000-0000000000d1", title: "Add the gauge", state: "needs_you", waiting: { kind: "proposal", summary: "Done.", files: [], applyBlocked: null, applyAs: null }, updatedAt: "2026-11-27T17:00:00.000Z", ...over }) as TaskView;
  const review = () => screen.getByRole("link", { name: "Review" });

  it("opens the work's chat with its changes, and says it came from Home", () => {
    render(<HomeBoard tasks={[work()]} projects={[project]} />);
    expect(review()).toHaveAttribute("href", `/c/${work().sessionId}?beside=diff:${work().id}`);
    expect(review()).toHaveAttribute("data-from", "Home");
  });

  it("keeps the review page for work whose chat was deleted", () => {
    render(<HomeBoard tasks={[work({ sessionId: null })]} projects={[project]} />);
    expect(review()).toHaveAttribute("href", `/tasks/${work().id}/review`);
  });
});

describe("failed work on Home (design check decision 3)", () => {
  const failed = { ...doneTask, title: "Nightly dependency audit", state: "failed", outcome: "It reached its spend cap.", work: { state: "failed", group: "waiting_on_you", unread: false, recap: { state: "failed", headline: "Nightly dependency audit", happened: "It reached its spend cap.", needsYou: "Look at what failed" } } } as TaskView;

  it("needs you, says why it failed, and isn't in Done", () => {
    render(<HomeBoard tasks={[failed]} projects={[]} />);
    expect(within(screen.getByRole("list", { name: "Needs you" })).getByRole("listitem")).toHaveTextContent("It reached its spend cap.");
    expect(screen.queryByRole("button", { name: /^Done/ })).toBeNull();
    expect(screen.queryByText("Nothing needs you")).toBeNull();
  });

  it("offers Try again, which opens a new chat with the same words", () => {
    render(<HomeBoard tasks={[failed]} projects={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again: Nightly dependency audit" }));
    expect(draftNew).toHaveBeenCalledWith("Check the chili", null);
    expect(screen.queryByRole("link", { name: "Reply" })).toBeNull();
  });
});

describe("the way to the Board from Home (navigation canvas, call 4)", () => {
  const open = () => screen.getAllByRole("button", { name: "Open Board" });

  it("stands once, on the first group there is", () => {
    render(<HomeBoard tasks={[{ ...doneTask, state: "working" }, { ...doneTask, id: "22222222-2222-4222-8222-222222222202", state: "queued" }]} projects={[]} />);
    expect(open()).toHaveLength(1);
    expect(within(screen.getByRole("region", { name: "Working" })).getByRole("button", { name: "Open Board" })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Coming up" })).getAllByRole("listitem")).toHaveLength(1);
    fireEvent.click(open()[0]!);
    expect(window.location.pathname).toBe("/tasks");
  });

  it("stands on Done when only Done work is left, and isn't there with no work at all", () => {
    render(<HomeBoard tasks={[doneTask]} projects={[]} />);
    expect(open()).toHaveLength(1);
    cleanup();
    render(<HomeBoard tasks={[]} projects={[]} />);
    expect(screen.queryByRole("button", { name: "Open Board" })).toBeNull();
  });
});
