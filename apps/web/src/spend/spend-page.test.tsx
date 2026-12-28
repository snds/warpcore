import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Spend } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { dayWords, resetWords, SpendPage, stateOf } from "./spend-page";
import { clockTime } from "../shell/format";

const refreshSpend = vi.hoisted(() => vi.fn());
vi.mock("../chat/conversation-state", () => ({ useAppStatus: () => ({ refreshSpend }) }));
vi.mock("../shell/notices", () => ({ ShellNotices: () => null }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  refreshSpend.mockClear();
});

const spendAt = (todayUsd: number, state: Spend["state"]): Spend => ({
  todayUsd,
  capUsd: 10,
  warning: state !== "ok",
  state,
  aliases: [
    { alias: "general", todayUsd: 1, capUsd: 10, state: "ok" },
    { alias: "coding", todayUsd: 8.2, capUsd: 10, state: "warning" },
    { alias: "strongest", todayUsd: 10, capUsd: 10, state: "paused" },
  ],
});

const open = (spend: Spend | Error = spendAt(3.4, "ok"), caps: { dailyUsd: number; taskUsd: number } | Error = { dailyUsd: 10, taskUsd: 2 }) => {
  const read = vi.spyOn(api, "spend").mockImplementation(() => (spend instanceof Error ? Promise.reject(spend) : Promise.resolve(spend)));
  vi.spyOn(api, "spendCaps").mockImplementation(() => (caps instanceof Error ? Promise.reject(caps) : Promise.resolve(caps)));
  render(<SpendPage />);
  return read;
};

describe("Spend (Warpcore U-20)", () => {
  it("names the day in plain words, and when it ends on this device's clock (page review issue 9)", () => {
    expect(dayWords()).toBe("Today");
    // When it resets, in the person's own time: the next 00:00 UTC.
    const midnight = new Date(Date.UTC(2026, 10, 13));
    expect(resetWords(new Date("2026-11-12T14:26:00Z"))).toBe(`Resets at ${clockTime(midnight)}`);
  });

  it("puts when the cap resets on the day's overline, as its description", async () => {
    open();
    const day = await screen.findByText("Spend · Today");
    expect(day).toHaveAccessibleDescription(/^Resets at \d{1,2}:\d\d/);
  });

  it("says near cap from an older server's warning alone", () => {
    expect(stateOf({ ...spendAt(8.5, "ok"), warning: true })).toBe("warning");
    expect(stateOf(spendAt(3.4, "ok"))).toBe("ok");
  });

  it("shows today against the cap, each alias against its own, and both caps", async () => {
    open();
    const bar = await screen.findByRole("progressbar", { name: "Today" });
    expect(bar).toHaveAttribute("aria-valuetext", "$3.40 of $10.00");
    expect(screen.getByText("$3.40")).toBeInTheDocument();
    expect(screen.getByText("of $10.00 today")).toBeInTheDocument();
    const aliases = screen.getByRole("list", { name: "By alias" });
    expect(within(aliases).getAllByRole("listitem")).toHaveLength(3);
    expect(aliases.querySelector('[data-alias="coding"]')!.textContent).toContain("of $10.00 · near cap");
    expect(aliases.querySelector('[data-alias="strongest"]')!.textContent).toContain("of $10.00 · paused");
    expect(aliases.querySelector('[data-alias="general"]')!.textContent).toContain("$1.00");
    const caps = screen.getByRole("region", { name: "Caps" });
    await waitFor(() => expect(within(caps).getByRole("group", { name: "Daily cap" })).toHaveTextContent("$10.00"));
    expect(within(caps).getByRole("group", { name: "Each piece of work" })).toHaveTextContent("$2.00");
    expect(within(caps).getAllByRole("button", { name: "Change" })).toHaveLength(2);
    expect(screen.queryByText("Near cap")).toBeNull();
    expect(screen.queryByText("Paused")).toBeNull();
  });

  it("marks near the cap and at it", async () => {
    open(spendAt(8.5, "warning"));
    expect(await screen.findByText("Near cap")).toBeInTheDocument();
    cleanup();
    open(spendAt(10, "paused"));
    expect(await screen.findByText("Paused")).toBeInTheDocument();
    expect(screen.getByText(/^Paid models wait until \d{1,2}(:\d\d)? [AP]M\. Free local models still answer\.$/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Today" })).toHaveAttribute("aria-valuetext", "$10.00 of $10.00, paused");
  });

  it("says spend couldn't be loaded, and tries again", async () => {
    const read = open(new ApiFailure(503, "no"));
    const empty = await screen.findByText("Spend couldn't be loaded");
    expect(empty).toBeInTheDocument();
    read.mockResolvedValue(spendAt(3.4, "ok"));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("progressbar", { name: "Today" })).toBeInTheDocument();
  });

  it("says it isn't tracked, with no caps and nothing to retry, on a Warpcore that counts none", async () => {
    open(new ApiFailure(404, "no"), new ApiFailure(404, "no"));
    expect(await screen.findByText("Spending isn't tracked here")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Providers" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Caps" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("still shows spend when the caps can't be read, with no rows to change", async () => {
    open(spendAt(3.4, "ok"), new ApiFailure(503, "no"));
    expect(await screen.findByText("Caps can't be changed right now.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
    expect(screen.getByRole("progressbar", { name: "Today" })).toBeInTheDocument();
  });

  it("changes a cap in the layer, and reads spend again after a silent save", async () => {
    const read = open();
    const save = vi.spyOn(api, "setSpendCaps").mockResolvedValue({ dailyUsd: 10, taskUsd: 3 });
    const caps = screen.getByRole("region", { name: "Caps" });
    const changes = await within(caps).findAllByRole("button", { name: "Change" });
    fireEvent.click(changes[1]!);
    const layer = await screen.findByRole("dialog", { name: "Caps" });
    const task = within(layer).getByRole("textbox", { name: "Each piece of work" });
    await waitFor(() => expect(task).toHaveFocus());
    fireEvent.change(task, { target: { value: "3" } });
    fireEvent.click(within(layer).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ dailyUsd: 10, taskUsd: 3 }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Caps" })).toBeNull());
    await waitFor(() => expect(within(caps).getByRole("group", { name: "Each piece of work" })).toHaveTextContent("$3.00"));
    expect(read).toHaveBeenCalledTimes(2);
    expect(refreshSpend).toHaveBeenCalled();
  });
});
