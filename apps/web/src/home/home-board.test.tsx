import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AutomationRun, Project } from "@warpcore/contracts";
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

  it("a scheduled task that started opens its task", () => {
    const taskId = "00000000-0000-4000-8000-0000000000e1";
    render(<HomeBoard tasks={[]} projects={[]} reminders={[run({ kind: "task", outcome: "started", message: "Update deps", taskId })]} />);
    expect(screen.getByRole("link", { name: "Open: Update deps" }).getAttribute("href")).toBe(`/tasks/${taskId}`);
  });

  it("says when a run failed", () => {
    render(<HomeBoard tasks={[]} projects={[]} reminders={[run({ outcome: "failed", message: "It couldn't run." })]} />);
    expect(screen.getByText(/Check the chili couldn't run/)).toBeTruthy();
  });

  it("counts reminders on the Needs you chip", () => {
    render(<HomeBoard tasks={[]} projects={[]} reminders={[run(), run({ id: "00000000-0000-4000-8000-0000000000a2" })]} />);
    expect(screen.getByRole("radio", { name: /Needs you/ }).textContent).toMatch(/2/);
  });

  it("hides reminders when one project is picked, since they belong to none", () => {
    render(<HomeBoard tasks={[]} projects={[project]} reminders={[run()]} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Project" }), { target: { value: project.id } });
    expect(screen.queryByText("Check the chili")).toBeNull();
  });

  it("shows nothing extra when nothing went off", () => {
    render(<HomeBoard tasks={[]} projects={[]} />);
    expect(screen.getByText("Nothing here yet.")).toBeTruthy();
  });
});
