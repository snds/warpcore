import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UpdateStatus } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { ServerUpdates } from "./server-updates";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const STATUS: UpdateStatus = {
  version: "0.1.0-main.20261108010203",
  enabled: true,
  off: null,
  autoCheck: true,
  state: "up_to_date",
  offered: null,
  byHand: false,
  error: null,
  checkedAt: "2026-11-08T01:00:00.000Z",
  link: "https://github.com/snds/releases/releases/tag/warpcore-main",
  install: null,
};
const COMMAND = "cd /mnt/user/appdata/warpcore/src && git pull && WARPCORE_VERSION=$(sh deploy/version.sh) docker compose -f deploy/compose.yaml up -d --build";

describe("server updates", () => {
  it("shows nothing to someone who isn't an owner", async () => {
    const get = vi.spyOn(api, "updates").mockRejectedValue(new ApiFailure(404, "No such route."));
    const { container } = render(<ServerUpdates />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(container.innerHTML).toBe("");
  });

  it("says where it stands, and reports the version", async () => {
    vi.spyOn(api, "updates").mockResolvedValue(STATUS);
    const onVersion = vi.fn();
    render(<ServerUpdates onVersion={onVersion} />);
    expect(await screen.findByText("Up to date")).toBeTruthy();
    expect(onVersion).toHaveBeenCalledWith(STATUS.version);
    expect(screen.getByRole("switch", { name: "Check every 6 hours" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("checks when asked, and gives the command for a newer build", async () => {
    vi.spyOn(api, "updates").mockResolvedValue(STATUS);
    vi.spyOn(api, "checkUpdates").mockResolvedValue({ ...STATUS, state: "available", offered: "0.1.0-main.20261109010203", install: { kind: "command", command: COMMAND } });
    render(<ServerUpdates />);
    fireEvent.click(await screen.findByRole("button", { name: "Check for updates" }));
    expect(await screen.findByText("0.1.0-main.20261109010203 available")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Update command" })).toHaveProperty("value", COMMAND);
    expect(screen.getByRole("button", { name: "Copy command" })).toBeTruthy();
    // The restart helper's button comes with D12's step 4.
    expect(screen.queryByRole("button", { name: /^Update/ })).toBeNull();
  });

  it("turns the automatic check off", async () => {
    vi.spyOn(api, "updates").mockResolvedValue(STATUS);
    const set = vi.spyOn(api, "setUpdateAutoCheck").mockResolvedValue({ ...STATUS, autoCheck: false });
    render(<ServerUpdates />);
    fireEvent.click(await screen.findByRole("switch", { name: "Check every 6 hours" }));
    await waitFor(() => expect(set).toHaveBeenCalledWith(false));
    await waitFor(() => expect(screen.getByRole("switch", { name: "Check every 6 hours" }).getAttribute("aria-checked")).toBe("false"));
  });

  it("says why a build made without a version can't check", async () => {
    vi.spyOn(api, "updates").mockResolvedValue({ ...STATUS, version: null, enabled: false, off: "Built here from source, so there's no version to compare.", state: "idle", link: null });
    render(<ServerUpdates />);
    expect((await screen.findByRole("status")).textContent).toMatch(/source/);
    expect(screen.getByRole("button", { name: "Check for updates" })).toHaveProperty("disabled", true);
  });
});
