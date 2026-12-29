import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UpdateStatus } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { ServerUpdates, statusLine } from "./server-updates";

/** Off: a button that keeps its focus says so with aria-disabled (Warpcore 4.0: disabled controls stay in the tab order). */
const off = (el: HTMLElement) => (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true";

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
const NO_HELPER: UpdateStatus = { ...STATUS, state: "available", offered: NEWER, install: { kind: "command", command: COMMAND, reason: "no-helper" } };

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
    expect(screen.getByRole("switch", { name: "Check for updates automatically" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("is busy while it checks, then says it's up to date and keeps Check for updates", async () => {
    vi.spyOn(api, "updates").mockResolvedValue(STATUS);
    let answer!: (status: UpdateStatus) => void;
    vi.spyOn(api, "checkUpdates").mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<ServerUpdates />);
    fireEvent.click(await screen.findByRole("button", { name: "Check for updates" }));
    expect(await screen.findByText("Checking")).toBeTruthy();
    const busy = screen.getByRole("button", { name: "Check for updates" });
    expect(off(busy)).toBe(true);
    expect(busy.getAttribute("aria-busy")).toBe("true");
    answer(STATUS);
    expect(await screen.findByText("Up to date")).toBeTruthy();
    expect(off(screen.getByRole("button", { name: "Check for updates" }))).toBe(false);
    expect(screen.queryByRole("button", { name: /^Update/ })).toBeNull();
  });

  it("offers Update to <version> when the helper can install a newer build, beside Check for updates", async () => {
    vi.spyOn(api, "updates").mockResolvedValue(STATUS);
    vi.spyOn(api, "checkUpdates").mockResolvedValue(WITH_HELPER);
    render(<ServerUpdates />);
    fireEvent.click(await screen.findByRole("button", { name: "Check for updates" }));
    expect(await screen.findByText(`${NEWER} available`)).toBeTruthy();
    const update = screen.getByRole("button", { name: `Update to ${NEWER}` });
    expect(off(update)).toBe(false);
    expect(screen.getByRole("button", { name: "Check for updates" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reload server" })).toBeTruthy();
    expect(screen.queryByText(/git pull/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Show the command" })).toBeNull();
  });

  it("without the helper, says it needs setup, links the help, and keeps the command behind a disclosure", async () => {
    vi.spyOn(api, "updates").mockResolvedValue(STATUS);
    vi.spyOn(api, "checkUpdates").mockResolvedValue(NO_HELPER);
    render(<ServerUpdates />);
    fireEvent.click(await screen.findByRole("button", { name: "Check for updates" }));
    expect(await screen.findByText(`${NEWER} available`)).toBeTruthy();
    expect(screen.getByText("This server needs a one-time setup first")).toBeTruthy();
    expect(screen.getByRole("link", { name: "How to set up" }).getAttribute("href")).toBe("https://github.com/snds/warpcore/blob/main/deploy/updates.md#turn-it-on-sean");
    // No one-click Update, no Reload server, and no raw command until asked.
    expect(screen.queryByRole("button", { name: /^Update/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reload server" })).toBeNull();
    expect(screen.getByRole("button", { name: "Check for updates" })).toBeTruthy();
    expect(screen.queryByText(COMMAND)).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show the command" }));
    expect(await screen.findByText(COMMAND)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy command" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hide the command" })).toBeTruthy();
  });

  it("turns the automatic check off", async () => {
    vi.spyOn(api, "updates").mockResolvedValue(STATUS);
    const set = vi.spyOn(api, "setUpdateAutoCheck").mockResolvedValue({ ...STATUS, autoCheck: false });
    render(<ServerUpdates />);
    fireEvent.click(await screen.findByRole("switch", { name: "Check for updates automatically" }));
    await waitFor(() => expect(set).toHaveBeenCalledWith(false));
    await waitFor(() => expect(screen.getByRole("switch", { name: "Check for updates automatically" }).getAttribute("aria-checked")).toBe("false"));
  });

  it("says why a build made without a version can't check", async () => {
    vi.spyOn(api, "updates").mockResolvedValue({ ...STATUS, version: null, enabled: false, off: "Built here from source, so there's no version to compare.", state: "idle", link: null });
    render(<ServerUpdates />);
    expect((await screen.findByRole("status")).textContent).toMatch(/source/);
    expect(off(screen.getByRole("button", { name: "Check for updates" }))).toBe(true);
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
    // The same button, busy: it can't be pressed twice.
    expect(off(screen.getByRole("button", { name: `Update to ${NEWER}` }))).toBe(true);
    expect(screen.getByRole("button", { name: `Update to ${NEWER}` }).getAttribute("aria-busy")).toBe("true");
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
    const update = screen.getByRole("button", { name: `Update to ${NEWER}` });
    const reload = screen.getByRole("button", { name: "Reload server" });
    expect(off(update)).toBe(true);
    expect(off(reload)).toBe(true);
    // Both stay in the tab order and say why.
    for (const button of [update, reload]) expect(document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent).toBe("Waits for Fix the login");
  });

  it("for a build that needs hands, says so in words, with the command behind a disclosure, not Update", async () => {
    vi.spyOn(api, "updates").mockResolvedValue({ ...WITH_HELPER, byHand: true, install: { kind: "command", command: COMMAND, reason: "by-hand" } });
    render(<ServerUpdates />);
    expect(await screen.findByText("This update needs a step on the server")).toBeTruthy();
    expect(screen.getByRole("link", { name: "What to do" }).getAttribute("href")).toMatch(/updates\.md#when-an-update-needs-a-step-on-the-server$/);
    expect(screen.queryByText("This server needs a one-time setup first")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Update/ })).toBeNull();
    expect(screen.queryByText(COMMAND)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show the command" }));
    expect(await screen.findByText(COMMAND)).toBeTruthy();
    // The helper is there, so restarting still takes one click.
    expect(screen.getByRole("button", { name: "Reload server" })).toBeTruthy();
  });

  it("says why a check failed, and offers it again", async () => {
    vi.spyOn(api, "updates").mockResolvedValue({ ...STATUS, state: "failed", error: "The release feed answered 503." });
    render(<ServerUpdates />);
    expect((await screen.findByRole("status")).textContent).toContain("The release feed answered 503.");
    expect(off(screen.getByRole("button", { name: "Check for updates" }))).toBe(false);
    expect(screen.queryByRole("button", { name: /^Update/ })).toBeNull();
  });

  it("says why the server refused an update", async () => {
    vi.spyOn(api, "updates").mockResolvedValue(WITH_HELPER);
    vi.spyOn(api, "updateServer").mockRejectedValue(new ApiFailure(409, "Updating waits for Fix the login."));
    render(<ServerUpdates />);
    fireEvent.click(await screen.findByRole("button", { name: `Update to ${NEWER}` }));
    expect((await screen.findByRole("alert")).textContent).toBe("Updating waits for Fix the login.");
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

  it("says each state in one line", () => {
    expect(statusLine({ ...STATUS, state: "idle" })).toBe("Not checked yet");
    expect(statusLine({ ...STATUS, state: "reloading" })).toBe("Restarting");
    expect(statusLine({ ...STATUS, state: "updating", step: "pull" })).toBe("Updating · Downloading");
    expect(statusLine({ ...STATUS, enabled: false, off: "Off here." })).toBe("Off here.");
  });
});

describe("server updates through the service app", () => {
  const READY: UpdateStatus = {
    ...STATUS,
    state: "available",
    offered: NEWER,
    install: { kind: "service-app" },
    serviceApp: { downloaded: true, previous: null, mode: { mode: "manual" }, serviceAppOffered: null },
  };

  it("says a release is downloaded ahead of time, and offers Restart to update", async () => {
    vi.spyOn(api, "updates").mockResolvedValue(READY);
    const update = vi.spyOn(api, "updateServer").mockResolvedValue({ ...READY, state: "updating", step: "Taking a backup" });
    render(<ServerUpdates />);
    expect(await screen.findByText(`${NEWER} downloaded, ready to install`)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reload server" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Restart to update" }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(await screen.findByText("Updating · Taking a backup")).toBeTruthy();
  });

  it("says it's still downloading", () => {
    expect(statusLine({ ...READY, serviceApp: { ...READY.serviceApp!, downloaded: false } })).toBe(`${NEWER} downloading`);
  });

  it("names the tasks an accepted update waits for", () => {
    expect(statusLine({ ...READY, state: "waiting", blockers: [{ id: "0", title: "Fix the login page" }] })).toBe("Waiting for Fix the login page");
  });

  it("on a server that updates itself: Update now, why a database change waits, and a check that follows", async () => {
    const itself: UpdateStatus = { ...READY, serviceApp: { ...READY.serviceApp!, mode: { mode: "nothing_lost" }, host: { database: true } } };
    expect(statusLine(itself)).toBe(`${NEWER} changes the database, so it waits for you`);
    expect(statusLine({ ...itself, serviceApp: { ...itself.serviceApp!, host: { database: false } } })).toBe(`${NEWER} available`);
    vi.spyOn(api, "updates").mockResolvedValue(itself);
    render(<ServerUpdates />);
    expect(await screen.findByRole("button", { name: "Update now" })).toBeTruthy();
    expect((screen.getByRole("combobox", { name: "Install updates" }) as HTMLSelectElement).value).toBe("nothing_lost");
  });

  it("offers Roll back to the kept version", async () => {
    const kept: UpdateStatus = { ...STATUS, serviceApp: { ...READY.serviceApp!, previous: "0.1.0-main.20261107010203" } };
    vi.spyOn(api, "updates").mockResolvedValue(kept);
    const back = vi.spyOn(api, "rollBackServer").mockResolvedValue({ ...kept, state: "rolling_back" });
    render(<ServerUpdates />);
    fireEvent.click(await screen.findByRole("button", { name: "Roll back to 0.1.0-main.20261107010203" }));
    await waitFor(() => expect(back).toHaveBeenCalled());
    expect(await screen.findByText("Rolling back")).toBeTruthy();
  });

  it("lets the owner choose when updates go in, with a window in server time", async () => {
    vi.spyOn(api, "updates").mockResolvedValue(READY);
    const setMode = vi.spyOn(api, "setUpdateMode").mockImplementation(async (mode) => ({ ...READY, serviceApp: { ...READY.serviceApp!, mode } }));
    render(<ServerUpdates />);
    const choice = (await screen.findByRole("combobox", { name: "Install updates" })) as HTMLSelectElement;
    expect(choice.value).toBe("manual");
    fireEvent.change(choice, { target: { value: "window" } });
    await waitFor(() => expect(setMode).toHaveBeenCalledWith({ mode: "window", from: "03:00", to: "05:00" }));
    fireEvent.change(await screen.findByLabelText("to"), { target: { value: "06:00" } });
    await waitFor(() => expect(setMode).toHaveBeenLastCalledWith({ mode: "window", from: "03:00", to: "06:00" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Install updates" }), { target: { value: "nothing_lost" } });
    await waitFor(() => expect(setMode).toHaveBeenLastCalledWith({ mode: "nothing_lost" }));
  });

  it("lists rollbacks and automatic updates with their backups", async () => {
    vi.spyOn(api, "updates").mockResolvedValue({
      ...READY,
      history: [
        { version: NEWER, from: STATUS.version, at: "2026-11-20T04:00:00.000Z", ok: true, failedStep: null, error: null, backup: "2026-11-20T040000Z", selfTest: null, kind: "update", automatic: true },
        { version: STATUS.version!, from: NEWER, at: "2026-11-20T05:00:00.000Z", ok: true, failedStep: null, error: null, backup: null, selfTest: null, kind: "rollback", automatic: false },
      ],
    });
    render(<ServerUpdates />);
    const list = await screen.findByRole("list", { name: "Recent updates" });
    expect(list.textContent).toContain("automatically");
    expect(list.textContent).toContain("backup 2026-11-20T040000Z");
    expect(list.textContent).toContain(`rolled back to ${STATUS.version}`);
  });
});
