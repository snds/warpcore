import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHostUpdates, hostUpdaterIn, parseHostStatus } from "./host";
import { UpdateRefused } from "./service";

const OLD = "0.1.0-main.20261228100000";
const NEW = "0.1.0-main.20261228110000";
const NOW = 1_798_500_000;

let dir: string;
let blockers: { id: string; title: string }[];
const hold = vi.fn();
const tasks = { holdingVms: async () => blockers, hold };
const make = () => createHostUpdates({ dir, srcDir: "/src", tasks, now: () => NOW * 1000, followMs: 5 });
/** What the script on the server writes. */
const host = (over: Record<string, string> = {}, history: string[] = []) =>
  writeFile(join(dir, "status/status"), [...Object.entries({ seen: String(NOW), state: "available", version: OLD, offered: NEW, ...over }).map(([k, v]) => `${k}=${v}`), ...history.map((h) => `history=${h}`), ""].join("\n"));
const asked = async (name: string) => Object.fromEntries((await readFile(join(dir, "requests", name), "utf8")).trim().split("\n").map((l) => l.split("=")));

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "updater-"));
  await mkdir(join(dir, "status"));
  await mkdir(join(dir, "requests"));
  blockers = [];
  hold.mockClear();
});

describe("Settings → Updates through the updater on the server", () => {
  it("is used only once its setup has run", async () => {
    expect(hostUpdaterIn(null)).toBe(false);
    expect(hostUpdaterIn(dir)).toBe(false);
    await host();
    expect(hostUpdaterIn(dir)).toBe(true);
  });

  it("goes in by itself until the owner chooses, and says when the database changes", async () => {
    await host({ database: "1", previous: "0.1.0-main.20261227100000" });
    const st = await make().status();
    expect(st).toMatchObject({ state: "available", version: OLD, offered: NEW, install: { kind: "service-app" } });
    expect(st.serviceApp).toMatchObject({ mode: { mode: "nothing_lost" }, previous: "0.1.0-main.20261227100000", host: { database: true } });
  });

  it("reads past updates, and leaves out a line it can't", () => {
    const { status } = parseHostStatus(`state=rolled_back\nhistory=${NOW}|${OLD}|${NEW}|rolled_back|2026-12-28T110000Z|1|It didn't start.\nhistory=nonsense\n`);
    expect(status.history).toEqual([{ at: NOW, from: OLD, to: NEW, result: "rolled_back", backup: "2026-12-28T110000Z", automatic: true, error: "It didn't start." }]);
  });

  it("asks for an update, and shows it as under way until the script picks it up", async () => {
    await host();
    const updates = make();
    expect(await updates.update()).toMatchObject({ state: "updating", step: "request" });
    const { id, action } = await asked("request");
    expect(action).toBe("update");
    // The script's own pattern (deploy/host/update.sh).
    expect(id).toMatch(/^[0-9a-z-]{8,40}$/);
    await host({ request: id!, state: "waiting" });
    blockers = [{ id: "t", title: "Fix the login page" }];
    expect(await updates.status()).toMatchObject({ state: "waiting", blockers: [{ title: "Fix the login page" }] });
  });

  it("asks for a check, and refuses what can't be done", async () => {
    await host({ state: "up_to_date", offered: "" });
    const updates = make();
    await expect(updates.update()).rejects.toThrow(UpdateRefused);
    await expect(updates.rollback()).rejects.toThrow(UpdateRefused);
    expect(await updates.check()).toMatchObject({ state: "checking" });
  });

  it("keeps the owner's choice for the script", async () => {
    await host();
    const updates = make();
    expect((await updates.setMode({ mode: "window", from: "03:00", to: "05:00" })).serviceApp?.mode).toEqual({ mode: "window", from: "03:00", to: "05:00" });
    expect(await asked("policy")).toEqual({ auto_check: "1", mode: "window", from: "03:00", to: "05:00" });
    expect((await updates.setAutoCheck(false)).autoCheck).toBe(false);
    expect((await updates.setMode({ mode: "manual" })).serviceApp?.mode).toEqual({ mode: "manual" });
    expect(await asked("policy")).toEqual({ auto_check: "0", mode: "manual" });
  });

  it("says when the script has stopped, but not while it's busy building", async () => {
    await host({ seen: String(NOW - 3600) });
    expect(await make().status()).toMatchObject({ enabled: false, off: "The server stopped looking for updates.", install: null });
    await host({ seen: String(NOW - 3600), state: "updating", step: "build" });
    expect(await make().status()).toMatchObject({ enabled: true, state: "updating" });
  });

  it("holds new work only when none is running, and lets go when the script is done", async () => {
    await host({ ask: "1798500000-1" });
    blockers = [{ id: "t", title: "Busy" }];
    const stop = await make().start();
    expect(await asked("free")).toEqual({ id: "1798500000-1", free: "0" });
    expect(hold).not.toHaveBeenCalled();
    blockers = [];
    await host({ ask: "1798500000-2" });
    await vi.waitFor(async () => expect(await asked("free")).toEqual({ id: "1798500000-2", free: "1" }));
    expect(hold).toHaveBeenLastCalledWith(true);
    await host({ state: "up_to_date", hold: "0" });
    await vi.waitFor(() => expect(hold).toHaveBeenLastCalledWith(false));
    stop();
  });

  it("holds from the start when it comes back in the middle of an update", async () => {
    await host({ state: "updating", step: "after", hold: "1" });
    const stop = await make().start();
    expect(hold).toHaveBeenCalledWith(true);
    stop();
  });
});
