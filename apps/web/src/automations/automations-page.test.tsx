import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Automation } from "@warpcore/contracts";
import { api } from "../chat/api";
import { AutomationsPage, forgetLastAutomations } from "./automations-page";
import { atPeriod, NewAutomation, periodOf, scheduleFrom } from "./new-automation";
import { scheduleWords } from "./words";

vi.mock("../shell/notices", () => ({ ShellNotices: () => null }));

// The repo list reads the app's chats.
vi.mock("../chat/conversation-state", async (actual) => ({ ...(await actual<object>()), useConversation: () => ({ sessions: [] }) }));
// cmdk scrolls the chosen row into view, which jsdom can't.
Element.prototype.scrollIntoView = () => {};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const reminder = (over: Partial<Automation> = {}): Automation => ({
  id: "00000000-0000-4000-8000-000000000001",
  kind: "reminder",
  title: "Re-sign the Linear app",
  instructions: "",
  projectId: null,
  schedule: { repeat: "daily", time: "09:00", timeZone: "UTC" },
  enabled: true,
  repo: null,
  spendCapUsd: null,
  factoryId: null,
  approved: false,
  nextRunAt: "2026-12-20T17:00:00.000Z",
  lastRunAt: null,
  lastOutcome: null,
  createdAt: "2026-11-26T00:00:00.000Z",
  updatedAt: "2026-11-26T00:00:00.000Z",
  ...over,
});

describe("scheduleFrom (TH.6)", () => {
  it("turns a time and a repeat into a schedule in the device's zone", () => {
    expect(scheduleFrom("2026-12-20T09:30", "daily", "America/Los_Angeles")).toEqual({ repeat: "daily", time: "09:30", timeZone: "America/Los_Angeles" });
    expect(scheduleFrom("2026-12-20T09:30", "weekly", "UTC")).toMatchObject({ repeat: "weekly", weekday: 0, time: "09:30" });
    expect(scheduleFrom("2026-12-20T09:30", "monthly", "UTC")).toMatchObject({ repeat: "monthly", day: 20 });
    expect(scheduleFrom("2026-12-20T09:30", "once")).toEqual({ repeat: "once", at: new Date("2026-12-20T09:30").toISOString() });
    expect(scheduleFrom("", "once")).toBeNull();
  });

  it("says a schedule in plain words", () => {
    expect(scheduleWords({ repeat: "monthly", day: 1, time: "09:00", timeZone: "UTC" })).toMatch(/^Monthly on the 1st at /);
    expect(scheduleWords({ repeat: "weekdays", time: "08:00", timeZone: "UTC" })).toMatch(/^Every weekday at /);
  });
});

describe("quick times of day", () => {
  it("names the period a time falls on, and moves a time to one, never into the past", () => {
    expect(periodOf("2026-12-20T09:00")).toBe("morning");
    expect(periodOf("2026-12-20T21:00")).toBe("night");
    expect(periodOf("2026-12-20T09:30")).toBeNull();
    const now = new Date(2026, 11, 20, 15, 0);
    expect(atPeriod("2026-12-21T09:00", 18, now)).toBe("2026-12-21T18:00");
    // 14:00 today has passed, so it's tomorrow's afternoon.
    expect(atPeriod("2026-12-20T09:00", 14, now)).toBe("2026-12-21T14:00");
  });
});

describe("Automations page (TH.6)", () => {
  it("lists each automation with its schedule and next run", async () => {
    vi.spyOn(api, "automations").mockResolvedValue([reminder()]);
    render(<AutomationsPage />);
    const list = await screen.findByRole("list", { name: "Automations" });
    expect(within(list).getByText("Re-sign the Linear app")).toBeTruthy();
    expect(within(list).getByText(/Every day at/)).toBeTruthy();
    expect(within(list).getByText(/^Next /)).toBeTruthy();
  });

  it("the switch pauses an automation and the row says so", async () => {
    vi.spyOn(api, "automations").mockResolvedValue([reminder()]);
    const update = vi.spyOn(api, "updateAutomation").mockResolvedValue(reminder({ enabled: false, nextRunAt: null }));
    render(<AutomationsPage />);
    fireEvent.click(await screen.findByRole("switch", { name: /Re-sign the Linear app/ }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(reminder().id, { enabled: false }));
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Automations" })).getByText("Paused")).toBeTruthy());
  });

  it("offers to make the first one when there are none", async () => {
    vi.spyOn(api, "automations").mockResolvedValue([]);
    render(<AutomationsPage />);
    expect(await screen.findByText("Nothing scheduled yet")).toBeTruthy();
  });

  it("says when the list can't be loaded", async () => {
    forgetLastAutomations();
    vi.spyOn(api, "automations").mockRejectedValue(new Error("down"));
    render(<AutomationsPage />);
    expect(await screen.findByText("Automations couldn't be loaded.")).toBeTruthy();
  });
});

describe("New automation: check-in (TH.6)", () => {
  it("asks a question on a schedule, with the question as what it asks", async () => {
    const made = reminder({ kind: "checkin", title: "What needs me today?" });
    const create = vi.spyOn(api, "createAutomation").mockResolvedValue(made);
    const onMade = vi.fn();
    render(<NewAutomation open onOpenChange={() => {}} onMade={onMade} />);
    fireEvent.click(await screen.findByRole("radio", { name: "Check-in" }));
    fireEvent.change(screen.getByLabelText("Ask Warpcore"), { target: { value: "What needs me today?" } });
    expect(screen.getByText(/Warpcore asks "What needs me today\?" and answers in a new chat/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(onMade).toHaveBeenCalledWith(made));
    expect(create.mock.calls[0]![0]).toMatchObject({ kind: "checkin", title: "What needs me today?", instructions: "What needs me today?" });
  });
});

describe("New automation: a task's repo", () => {
  it("is picked from a list, or typed, as New task's is", async () => {
    const create = vi.spyOn(api, "createAutomation").mockResolvedValue(reminder({ kind: "task" }));
    vi.spyOn(api, "tasks").mockResolvedValue({ tasks: [], available: true });
    render(<NewAutomation open onOpenChange={() => {}} onMade={() => {}} />);
    fireEvent.click(await screen.findByRole("radio", { name: "Scheduled work" }));
    fireEvent.change(screen.getByLabelText("What to do"), { target: { value: "Update minor versions" } });
    fireEvent.click(screen.getByRole("button", { name: "Repo No repo" }));
    const list = await screen.findByRole("dialog", { name: "Repo" });
    fireEvent.change(within(list).getByRole("combobox"), { target: { value: "snds/unicron" } });
    fireEvent.click(within(list).getByRole("option", { name: "Use snds/unicron" }));
    expect(await screen.findByRole("button", { name: "Repo snds/unicron" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0]![0]).toMatchObject({ kind: "task", repo: "https://github.com/snds/unicron" });
  });
});

describe("New automation: a factory", () => {
  const PROJECT = "00000000-0000-4000-8000-000000000091";
  const FACTORY = "00000000-0000-4000-8000-000000000070";
  const kept = () => vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ factories: [{ id: FACTORY, projectId: PROJECT, name: "New screen", state: "kept", steps: [{ id: "00000000-0000-4000-8000-000000000071", who: "design", title: "Design it", words: "" }] }] }));

  it("does the work in place of one agent, with no repo or cap to set", async () => {
    kept();
    const create = vi.spyOn(api, "createAutomation").mockResolvedValue(reminder({ kind: "task" }));
    render(<NewAutomation open projectId={PROJECT} onOpenChange={() => {}} onMade={() => {}} />);
    fireEvent.click(await screen.findByRole("radio", { name: "Scheduled work" }));
    fireEvent.change(screen.getByLabelText("What to do"), { target: { value: "Refresh the reports screen" } });
    fireEvent.change(await screen.findByLabelText("Done by"), { target: { value: FACTORY } });
    expect(screen.queryByRole("button", { name: /^Repo/ })).toBeNull();
    expect(screen.getByText(/New screen works on: Refresh the reports screen/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0]![0]).toMatchObject({ kind: "task", projectId: PROJECT, factoryId: FACTORY, repo: null, spendCapUsd: null });
  });

  it("can go back to one agent", async () => {
    kept();
    const update = vi.spyOn(api, "updateAutomation").mockResolvedValue(reminder({ kind: "task" }));
    render(<NewAutomation open editing={reminder({ kind: "task", projectId: PROJECT, factoryId: FACTORY })} onOpenChange={() => {}} onMade={() => {}} />);
    await screen.findByRole("option", { name: "New screen" });
    fireEvent.change(screen.getByLabelText("Done by"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0]![1]).toMatchObject({ factoryId: null });
  });
});

describe("Automations page: scheduled tasks (TH.6)", () => {
  it("a task that hasn't been approved says so, and Approve runs it", async () => {
    const task = reminder({ id: "00000000-0000-4000-8000-000000000002", kind: "task", title: "Weekly dependency check" });
    vi.spyOn(api, "automations").mockResolvedValue([task]);
    const approve = vi.spyOn(api, "approveAutomation").mockResolvedValue({ run: {} as never, automation: { ...task, approved: true } });
    render(<AutomationsPage />);
    expect(await screen.findByText("Needs your OK")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Approve Weekly dependency check" }));
    await waitFor(() => expect(approve).toHaveBeenCalledWith(task.id));
    expect(await screen.findByRole("button", { name: "Run Weekly dependency check now" })).toBeTruthy();
  });

  it("opens one to edit it, lists its runs, saves the change, and marks a failed last run (audit G8)", async () => {
    const one = reminder({ lastOutcome: "failed" });
    vi.spyOn(api, "automations").mockResolvedValue([one]);
    vi.spyOn(api, "automationRuns").mockResolvedValue([
      { id: "00000000-0000-4000-8000-0000000000a1", automationId: one.id, kind: "reminder", title: one.title, outcome: "failed", message: "The server was asleep.", at: "2026-11-27T17:00:00.000Z", sessionId: null, taskId: null, seenAt: null },
    ]);
    const update = vi.spyOn(api, "updateAutomation").mockImplementation(async (_id, change) => ({ ...one, ...change }) as Automation);
    render(<AutomationsPage />);
    expect(await screen.findByText("Last run failed")).toBeTruthy();
    fireEvent.click((await screen.findAllByRole("button", { name: /^Re-sign the Linear app/ }))[0]!);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("textbox", { name: "Remind me to" })).toHaveValue("Re-sign the Linear app");
    expect(await within(dialog).findByText("The server was asleep.")).toBeTruthy();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Remind me to" }), { target: { value: "Re-sign Linear" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(one.id, expect.objectContaining({ title: "Re-sign Linear" })));
  });
});
