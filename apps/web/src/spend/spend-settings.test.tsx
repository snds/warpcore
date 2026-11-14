import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Spend } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { SpendMeter, SpendSettings } from "./spend-settings";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SPEND: Spend = {
  todayUsd: 8.5,
  capUsd: 10,
  warning: true,
  state: "warning",
  aliases: [
    { alias: "general", todayUsd: 1, capUsd: 10, state: "ok" },
    { alias: "strongest", todayUsd: 10, capUsd: 10, state: "paused" },
  ],
};

describe("spend meter", () => {
  it("says the spend and the pause to a screen reader, and stops at the cap", () => {
    render(<SpendMeter label="strongest" todayUsd={12} capUsd={10} state="paused" />);
    const meter = screen.getByRole("meter", { name: "strongest" });
    expect(meter.getAttribute("aria-valuetext")).toBe("$12.00 of $10.00, paused");
    expect(meter.getAttribute("aria-valuenow")).toBe("10");
    expect(meter.dataset.state).toBe("paused");
  });

  it("is full, and paused, at a $0 cap", () => {
    render(<SpendMeter label="Today" todayUsd={0} capUsd={0} state="paused" />);
    expect((screen.getByRole("meter").firstElementChild as HTMLElement).style.width).toBe("100%");
  });
});

describe("spend settings", () => {
  it("shows today against the cap, each alias, and which are paused", async () => {
    vi.spyOn(api, "spend").mockResolvedValue(SPEND);
    vi.spyOn(api, "spendCaps").mockResolvedValue({ dailyUsd: 10, taskUsd: 2 });
    render(<SpendSettings />);
    expect(await screen.findByText("Near cap")).toBeTruthy();
    expect(screen.getByRole("meter", { name: "Today" }).dataset.state).toBe("warning");
    expect(screen.getByRole("meter", { name: "strongest" }).dataset.state).toBe("paused");
    expect(screen.getByRole("meter", { name: "general" }).dataset.state).toBe("ok");
    expect(await screen.findByLabelText("Daily cap")).toHaveProperty("value", "10");
    expect(screen.getByLabelText("Per task")).toHaveProperty("value", "2");
    // Nothing to save until something changes.
    expect(screen.queryByRole("button", { name: "Save caps" })).toBeNull();
  });

  it("saves both caps", async () => {
    vi.spyOn(api, "spend").mockResolvedValue(SPEND);
    vi.spyOn(api, "spendCaps").mockResolvedValue({ dailyUsd: 10, taskUsd: 2 });
    const set = vi.spyOn(api, "setSpendCaps").mockImplementation(async (caps) => caps);
    render(<SpendSettings />);
    fireEvent.change(await screen.findByLabelText("Daily cap"), { target: { value: "25" } });
    fireEvent.change(screen.getByLabelText("Per task"), { target: { value: "0.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save caps" }));
    await waitFor(() => expect(set).toHaveBeenCalledWith({ dailyUsd: 25, taskUsd: 0.5 }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save caps" })).toBeNull());
  });

  it("won't save a cap out of range, and says the range", async () => {
    vi.spyOn(api, "spend").mockResolvedValue(SPEND);
    vi.spyOn(api, "spendCaps").mockResolvedValue({ dailyUsd: 10, taskUsd: 2 });
    const set = vi.spyOn(api, "setSpendCaps");
    render(<SpendSettings />);
    fireEvent.change(await screen.findByLabelText("Daily cap"), { target: { value: "51" } });
    expect(screen.getByRole("alert").textContent).toBe("Daily $0–50, per task $0–10.");
    expect(screen.getByRole("button", { name: "Save caps" })).toHaveProperty("disabled", true);
    fireEvent.submit(screen.getByRole("form", { name: "Spend caps" }));
    expect(set).not.toHaveBeenCalled();
  });

  it("says why a save failed", async () => {
    vi.spyOn(api, "spend").mockResolvedValue(SPEND);
    vi.spyOn(api, "spendCaps").mockResolvedValue({ dailyUsd: 10, taskUsd: 2 });
    vi.spyOn(api, "setSpendCaps").mockRejectedValue(new ApiFailure(503, "Caps can't be changed right now. Try again in a moment."));
    render(<SpendSettings />);
    fireEvent.change(await screen.findByLabelText("Daily cap"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save caps" }));
    expect((await screen.findByRole("alert")).textContent).toContain("can't be changed");
  });

  it("still shows spend when the caps can't be read", async () => {
    vi.spyOn(api, "spend").mockResolvedValue(SPEND);
    vi.spyOn(api, "spendCaps").mockRejectedValue(new ApiFailure(503, "no"));
    render(<SpendSettings />);
    expect(await screen.findByText("Caps can't be changed right now.")).toBeTruthy();
    expect(screen.getByRole("meter", { name: "Today" })).toBeTruthy();
  });
});
