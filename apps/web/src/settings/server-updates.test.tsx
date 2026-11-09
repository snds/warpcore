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
  step: null,
  canReload: false,
  blockers: [],
  history: [],
};
const NEWER = "0.1.0-main.20261109010203";
const WITH_HELPER: UpdateStatus = { ...STATUS, state: "available", offered: NEWER, install: { kind: "helper" }, canReload: true };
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

  it("updates in one click, follows the helper's steps, and loads the new build when it's back", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    const get = vi.spyOn(api, "updates").mockResolvedValue(WITH_HELPER);
    vi.spyOn(api, "updateServer").mockResolvedValue({ ...WITH_HELPER, state: "updating", step: "request" });
    render(<ServerUpdates />);
    fireEvent.click(await screen.findByRole("button", { name: `Update to ${NEWER}` }));
    expect(await screen.findByText("Updating · Starting")).toBeTruthy();
    // The API is restarting: a failed look is expected, and the page keeps waiting.
    get.mockRejectedValueOnce(new ApiFailure(502, "Bad gateway"));
    await vi.advanceTimersByTimeAsync(3_000);
    get.mockResolvedValueOnce({ ...WITH_HELPER, state: "updating", step: "before" });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await screen.findByText("Updating · Backing up")).toBeTruthy();
    const record = { version: NEWER, from: STATUS.version, at: "2026-11-09T01:00:00.000Z", ok: true, failedStep: null, error: null, backup: "2026-11-09T010030Z", selfTest: { ok: true, output: "" } };
    get.mockResolvedValue({ ...STATUS, version: NEWER, canReload: true, history: [record] });
    await vi.advanceTimersByTimeAsync(3_000);
    await waitFor(() => expect(reload).toHaveBeenCalled());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("waits for tasks holding a VM, and names them", async () => {
    vi.spyOn(api, "updates").mockResolvedValue({ ...WITH_HELPER, blockers: [{ id: "t1", title: "Fix the login" }] });
    render(<ServerUpdates />);
    expect(await screen.findByText("Waits for Fix the login")).toBeTruthy();
    expect(screen.getByRole("button", { name: `Update to ${NEWER}` })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Reload server" })).toHaveProperty("disabled", true);
  });

  it("shows the command, not Update, for a build that needs hands", async () => {
    vi.spyOn(api, "updates").mockResolvedValue({ ...WITH_HELPER, byHand: true, install: { kind: "command", command: COMMAND } });
    render(<ServerUpdates />);
    expect(await screen.findByRole("textbox", { name: /Update command/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Update to/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Reload server" })).toBeTruthy();
  });

  it("names the backup for each update, and a failure", async () => {
    const ok = { version: NEWER, from: STATUS.version, at: "2026-11-09T01:00:00.000Z", ok: true, failedStep: null, error: null, backup: "2026-11-09T010030Z", selfTest: { ok: false, output: "escape" } };
    const stopped = { ...ok, version: "0.1.0-main.20261109020000", ok: false, failedStep: "before", error: "The backup failed.", backup: null, selfTest: null };
    vi.spyOn(api, "updates").mockResolvedValue({ ...STATUS, history: [stopped, ok] });
    render(<ServerUpdates />);
    const list = await screen.findByRole("list", { name: "Recent updates" });
    expect(list.textContent).toContain("stopped at backing up: The backup failed.");
    expect(list.textContent).toContain(`${NEWER} · self-test failed · backup 2026-11-09T010030Z`);
  });
});
