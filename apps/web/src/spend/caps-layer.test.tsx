import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiFailure } from "../chat/api";
import { CapsLayer } from "./caps-layer";

const refreshSpend = vi.hoisted(() => vi.fn());
vi.mock("../chat/conversation-state", () => ({ useAppStatus: () => ({ refreshSpend }) }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  refreshSpend.mockClear();
});

describe("the caps layer", () => {
  it("shows nothing, and asks the server nothing, until it's opened", () => {
    const read = vi.spyOn(api, "spendCaps").mockResolvedValue({ dailyUsd: 10, taskUsd: 2 });
    render(<CapsLayer open={false} onOpenChange={() => {}} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it("holds today's caps form: it reads the caps, saves a change, and the top bar's figure is read again", async () => {
    vi.spyOn(api, "spendCaps").mockResolvedValue({ dailyUsd: 10, taskUsd: 2 });
    const save = vi.spyOn(api, "setSpendCaps").mockResolvedValue({ dailyUsd: 12, taskUsd: 2 });
    render(<CapsLayer open onOpenChange={() => {}} />);
    const layer = await screen.findByRole("dialog", { name: "Caps" });
    const daily = await within(layer).findByRole("spinbutton", { name: "Daily cap" });
    expect(daily).toHaveValue(10);
    expect(within(layer).getByRole("spinbutton", { name: "Per task" })).toHaveValue(2);
    // Nothing to save until something changes.
    expect(within(layer).queryByRole("button", { name: "Save caps" })).toBeNull();
    fireEvent.change(daily, { target: { value: "12" } });
    fireEvent.click(within(layer).getByRole("button", { name: "Save caps" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ dailyUsd: 12, taskUsd: 2 }));
    await waitFor(() => expect(refreshSpend).toHaveBeenCalledTimes(1));
  });

  it("refuses a cap out of range before it is sent, and says the server's words when a save fails", async () => {
    vi.spyOn(api, "spendCaps").mockResolvedValue({ dailyUsd: 10, taskUsd: 2 });
    const save = vi.spyOn(api, "setSpendCaps").mockRejectedValue(new ApiFailure(403, "Only an owner can change the caps."));
    render(<CapsLayer open onOpenChange={() => {}} />);
    const layer = await screen.findByRole("dialog", { name: "Caps" });
    const task = await within(layer).findByRole("spinbutton", { name: "Per task" });
    fireEvent.change(task, { target: { value: "999" } });
    expect(within(layer).getByRole("alert")).toHaveTextContent(/per task \$0/);
    expect(within(layer).getByRole("button", { name: "Save caps" })).toBeDisabled();
    fireEvent.change(task, { target: { value: "3" } });
    fireEvent.click(within(layer).getByRole("button", { name: "Save caps" }));
    expect(await within(layer).findByText("Only an owner can change the caps.")).toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(1);
    expect(refreshSpend).not.toHaveBeenCalled();
  });

  it("says so when the caps can't be read", async () => {
    vi.spyOn(api, "spendCaps").mockRejectedValue(new ApiFailure(503, "Not now."));
    render(<CapsLayer open onOpenChange={() => {}} />);
    expect(await screen.findByText("Caps can't be changed right now.")).toBeInTheDocument();
  });
});
