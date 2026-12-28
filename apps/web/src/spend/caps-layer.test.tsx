import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiFailure } from "../chat/api";
import { CapsLayer, capTyped } from "./caps-layer";

const refreshSpend = vi.hoisted(() => vi.fn());
vi.mock("../chat/conversation-state", () => ({ useAppStatus: () => ({ refreshSpend }) }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  refreshSpend.mockClear();
});

const RANGE = "Daily $0–50, each piece of work $0–10.";

describe("a typed cap", () => {
  it("is whole cents from $0 to its limit", () => {
    expect(capTyped("10", 50)).toBe(10);
    expect(capTyped("$2.50", 10)).toBe(2.5);
    expect(capTyped("0", 10)).toBe(0);
    expect(capTyped("10.001", 50)).toBeNull();
    expect(capTyped("51", 50)).toBeNull();
    expect(capTyped("-1", 50)).toBeNull();
    expect(capTyped("", 50)).toBeNull();
  });
});

describe("the caps layer (Warpcore U-20)", () => {
  it("shows nothing, and asks the server nothing, until it's opened", () => {
    const read = vi.spyOn(api, "spendCaps").mockResolvedValue({ dailyUsd: 10, taskUsd: 2 });
    render(<CapsLayer open={false} onOpenChange={() => {}} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it("reads the caps, saves a change silently, closes, and the top bar's figure is read again", async () => {
    vi.spyOn(api, "spendCaps").mockResolvedValue({ dailyUsd: 10, taskUsd: 2 });
    const save = vi.spyOn(api, "setSpendCaps").mockResolvedValue({ dailyUsd: 12, taskUsd: 2 });
    const onOpenChange = vi.fn();
    const onSaved = vi.fn();
    render(<CapsLayer open onOpenChange={onOpenChange} onSaved={onSaved} />);
    const layer = await screen.findByRole("dialog", { name: "Caps" });
    const daily = await within(layer).findByRole("textbox", { name: "Daily cap" });
    expect(daily).toHaveValue("10.00");
    expect(within(layer).getByRole("textbox", { name: "Each piece of work" })).toHaveValue("2.00");
    fireEvent.change(daily, { target: { value: "12" } });
    fireEvent.click(within(layer).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ dailyUsd: 12, taskUsd: 2 }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onSaved).toHaveBeenCalledWith({ dailyUsd: 12, taskUsd: 2 });
    expect(refreshSpend).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("starts from the caps it's given, and focuses the field whose Change opened it", async () => {
    const read = vi.spyOn(api, "spendCaps");
    render(<CapsLayer open onOpenChange={() => {}} caps={{ dailyUsd: 10, taskUsd: 2 }} focus="task" />);
    const task = await screen.findByRole("textbox", { name: "Each piece of work" });
    await waitFor(() => expect(task).toHaveFocus());
    expect(read).not.toHaveBeenCalled();
  });

  it("refuses a cap out of range before it is sent: Save stays focusable with the range as its reason", async () => {
    vi.spyOn(api, "spendCaps").mockResolvedValue({ dailyUsd: 10, taskUsd: 2 });
    const save = vi.spyOn(api, "setSpendCaps");
    render(<CapsLayer open onOpenChange={() => {}} />);
    const layer = await screen.findByRole("dialog", { name: "Caps" });
    fireEvent.change(await within(layer).findByRole("textbox", { name: "Each piece of work" }), { target: { value: "10.50" } });
    expect(within(layer).getByRole("alert")).toHaveTextContent(RANGE);
    const button = within(layer).getByRole("button", { name: "Save" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleDescription(RANGE);
    fireEvent.click(button);
    fireEvent.submit(within(layer).getByRole("form", { name: "Caps" }));
    expect(save).not.toHaveBeenCalled();
  });

  it("says the server's words when a save fails, and stays open", async () => {
    vi.spyOn(api, "spendCaps").mockResolvedValue({ dailyUsd: 10, taskUsd: 2 });
    const save = vi.spyOn(api, "setSpendCaps").mockRejectedValue(new ApiFailure(403, "Only an owner can change the caps."));
    const onOpenChange = vi.fn();
    render(<CapsLayer open onOpenChange={onOpenChange} />);
    const layer = await screen.findByRole("dialog", { name: "Caps" });
    fireEvent.change(await within(layer).findByRole("textbox", { name: "Each piece of work" }), { target: { value: "3" } });
    fireEvent.click(within(layer).getByRole("button", { name: "Save" }));
    expect(await within(layer).findByText("Only an owner can change the caps.")).toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(1);
    expect(refreshSpend).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("asks before throwing a typed change away, except on Cancel", async () => {
    vi.spyOn(api, "spendCaps").mockResolvedValue({ dailyUsd: 10, taskUsd: 2 });
    const onOpenChange = vi.fn();
    render(<CapsLayer open onOpenChange={onOpenChange} />);
    const layer = await screen.findByRole("dialog", { name: "Caps" });
    fireEvent.change(await within(layer).findByRole("textbox", { name: "Daily cap" }), { target: { value: "20" } });
    fireEvent.click(within(layer).getByRole("button", { name: "Close" }));
    const ask = await screen.findByRole("alertdialog", { name: "Discard changes?" }).catch(() => screen.findByRole("dialog", { name: "Discard changes?" }));
    expect(onOpenChange).not.toHaveBeenCalled();
    await waitFor(() => expect(within(ask).getByRole("button", { name: "Keep editing" })).toHaveFocus());
    fireEvent.click(within(ask).getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    onOpenChange.mockClear();
    fireEvent.click(within(layer).getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("says so when the caps can't be read, and offers no Save", async () => {
    vi.spyOn(api, "spendCaps").mockRejectedValue(new ApiFailure(503, "Not now."));
    render(<CapsLayer open onOpenChange={() => {}} />);
    expect(await screen.findByText("Caps can't be changed right now.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });
});
