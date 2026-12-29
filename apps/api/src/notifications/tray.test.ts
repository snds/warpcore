import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { MonitorAttention, Spend, UpdateStatus } from "@warpcore/contracts";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import type { Db } from "../db/client";
import { automationRuns, automations, imports, notifications, notificationTrays, projects, tasks } from "../db/schema";
import { createSessionStore } from "../sessions/store";
import { automationSource, DOWN_MS, importSource, modelsSource, monitorSource, signinSource, spendingSource, synapseSource, taskSource, updateSource, yourServerSource } from "./sources";
import { createTray, type Fact, type Source } from "./tray";

let db: Db;
let now: Date;
const START = "2026-12-22T17:00:00.000Z";
const pass = (minutes: number) => void (now = new Date(now.getTime() + minutes * 60_000));
const tick = () => now.getTime();
const ana = { sub: "ana", owner: true };

beforeAll(async () => {
  const pg = drizzle(new PGlite());
  await migrate(pg, { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
  db = pg as unknown as Db;
}, 60_000);
beforeEach(async () => {
  now = new Date(START);
  await db.delete(notifications);
  await db.delete(notificationTrays);
});

const make = (...sources: Source[]) => createTray({ db, sources, clock: () => now });
const fact = (over: Partial<Fact> = {}): Fact => ({ id: "a", stamp: "1", kind: "signin", tone: "soon", title: "Linear signs out", body: "", action: null, canSnooze: true, ...over });

describe("the tray", { timeout: 30_000 }, () => {
  let facts: Fact[] | null;
  const from: Source = { name: "signin", read: async () => facts };

  it("marks the bell until it's opened, and keeps each one unread until it's read", async () => {
    facts = [fact()];
    const tray = make(from);
    expect(await tray.list(ana)).toMatchObject([{ unread: true, fresh: true }]);
    pass(1);
    await tray.opened("ana");
    const [it] = await tray.list(ana);
    expect(it).toMatchObject({ unread: true, fresh: false });
    await tray.mark("ana", [it!.id], true);
    expect(await tray.list(ana)).toMatchObject([{ unread: false }]);
    await tray.mark("ana", [it!.id], false);
    expect(await tray.list(ana)).toMatchObject([{ unread: true, fresh: false }]);
  });

  it("puts one away until its time, then brings it back new", async () => {
    facts = [fact()];
    const tray = make(from);
    const [it] = await tray.list(ana);
    await tray.mark("ana", [it!.id], true);
    await tray.opened("ana");
    const until = new Date(tick() + 3_600_000);
    expect(await tray.snooze("ana", it!.id, until)).toBe("ok");
    expect(await tray.list(ana)).toMatchObject([{ snoozedUntil: until.toISOString(), fresh: false }]);
    pass(61);
    expect(await tray.list(ana)).toMatchObject([{ snoozedUntil: null, unread: true, fresh: true, at: until.toISOString() }]);
  });

  it("never snoozes past the deadline, into the past, or what can't wait", async () => {
    facts = [fact({ dueAt: new Date(tick() + 3_600_000) }), fact({ id: "b", canSnooze: false })];
    const tray = make(from);
    const all = await tray.list(ana);
    const due = all.find((it) => it.dueAt)!;
    const cannot = all.find((it) => !it.dueAt)!;
    expect(await tray.snooze("ana", due.id, new Date(tick() + 3_600_001))).toBe("refused");
    expect(await tray.snooze("ana", due.id, new Date(tick() - 1))).toBe("refused");
    expect(await tray.snooze("ana", cannot.id, new Date(tick() + 1000))).toBe("refused");
    expect(await tray.snooze("ben", due.id, new Date(tick() + 1000))).toBe("not_found");
  });

  it("says it again when it happens again or there are more, and not when only the words change", async () => {
    facts = [fact({ count: 4 })];
    const tray = make(from);
    const [it] = await tray.list(ana);
    await tray.mark("ana", [it!.id], true);
    pass(1);
    facts = [fact({ count: 3, title: "3 fixes" })];
    expect(await tray.list(ana)).toMatchObject([{ id: it!.id, title: "3 fixes", unread: false }]);
    facts = [fact({ count: 5 })];
    expect(await tray.list(ana)).toMatchObject([{ id: it!.id, unread: true, fresh: true }]);
    await tray.snooze("ana", it!.id, new Date(tick() + 3_600_000));
    facts = [fact({ count: 5, stamp: "2", tone: "stopped" })];
    expect(await tray.list(ana)).toMatchObject([{ tone: "stopped", snoozedUntil: null, unread: true }]);
  });

  it("clears what's over, and keeps what it has while a source can't say", async () => {
    facts = [fact()];
    const tray = make(from, { name: "broken", read: async () => Promise.reject(new Error("no")) });
    await tray.list(ana);
    facts = null;
    expect(await tray.list(ana)).toHaveLength(1);
    facts = [];
    expect(await tray.list(ana)).toEqual([]);
    facts = [fact()];
    expect(await tray.list(ana)).toMatchObject([{ unread: true }]);
  });

  it("lists unread first, the most serious first", async () => {
    facts = [fact({ id: "blue", tone: "info", title: "blue" }), fact({ id: "red", tone: "stopped", title: "red" }), fact({ id: "amber", title: "amber" })];
    const tray = make(from);
    const all = await tray.list(ana);
    expect(all.map((it) => it.title)).toEqual(["red", "amber", "blue"]);
    await tray.mark("ana", [all[0]!.id], true);
    expect((await tray.list(ana)).map((it) => it.title)).toEqual(["amber", "blue", "red"]);
  });

  it("is each person's own, over the API", async () => {
    facts = [fact()];
    const tray = make(from);
    const app = createApp({ verify: async (token) => ({ email: `${token}@example.com`, sub: token }) }, createSessionStore(db), ...(Array(24).fill(undefined) as []), tray as never);
    const call = (who: string, path: string, body?: unknown) => app.request(`/api/notifications${path}`, { method: body === undefined ? "GET" : "POST", headers: { [ACCESS_HEADER]: who, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const [it] = (await (await call("ana", "")).json()).notifications;
    expect((await call("ben", "/read", { ids: [it.id], read: true })).status).toBe(204);
    expect((await call("ben", `/${it.id}/snooze`, { until: null })).status).toBe(404);
    expect((await call("ana", `/${it.id}/snooze`, { until: "2020-01-01T00:00:00Z" })).status).toBe(400);
    expect((await call("ana", "/opened", {})).status).toBe(204);
    expect((await (await call("ana", "")).json()).notifications).toMatchObject([{ unread: true, fresh: false }]);
  });
});

describe("what the tray is told", { timeout: 30_000 }, () => {
  const look = (owner: boolean | null = true) => ({ sub: "ana", owner, now, since: new Date(START), fresh: false });

  it("a sign-in: running out, then ended, then renewed", async () => {
    let answer = { signedIn: true, expiresAt: "2026-12-25T23:00:00.000Z" as string | null };
    const source = signinSource({ signin: async () => answer } as never, tick);
    expect(await source.read(look())).toMatchObject([{ tone: "soon", title: "Linear signs out", dueAt: new Date("2026-12-25T23:00:00Z"), canSnooze: true }]);
    answer = { signedIn: false, expiresAt: null };
    pass(2);
    expect(await source.read(look())).toMatchObject([{ tone: "stopped", title: "Linear signed out", canSnooze: false }]);
    answer = { signedIn: true, expiresAt: null };
    pass(2);
    expect(await source.read(look())).toEqual([]);
  });

  it("the person's own server: only once its sign-in ran out", async () => {
    let state = "on";
    const source = yourServerSource(() => ({ state, url: "https://warpcore.example.com" }));
    expect(await source.read(look())).toEqual([]);
    state = "expired";
    expect(await source.read(look())).toMatchObject([{ tone: "stopped", title: "Signed out of warpcore.example.com", action: { kind: "open", path: "/settings/profile" } }]);
  });

  it("models: only once they've been gone a while", async () => {
    let up = false;
    const source = modelsSource(async () => up, tick);
    expect(await source.read(look())).toBeNull();
    now = new Date(tick() + DOWN_MS);
    expect(await source.read(look())).toMatchObject([{ tone: "stopped", action: { kind: "retry" } }]);
    up = true;
    expect(await source.read({ ...look(), fresh: true })).toEqual([]);
  });

  it("spending, near the cap and at it", async () => {
    const spend = (state: Spend["state"]): Spend => ({ todayUsd: 4.1, capUsd: 5, warning: true, state, aliases: [] });
    expect(await spendingSource(async () => spend("ok"), tick).read(look())).toEqual([]);
    expect(await spendingSource(async () => spend("warning"), tick).read(look())).toMatchObject([{ tone: "soon", body: "$4.10 of $5.00 spent today." }]);
    expect(await spendingSource(async () => spend("paused"), tick).read(look())).toMatchObject([{ tone: "stopped" }]);
  });

  it("an update and Synapse's items, to their owners alone", async () => {
    const status = { enabled: true, state: "available", offered: "2.0.0", install: { kind: "helper" }, history: [] as UpdateStatus["history"] } as UpdateStatus;
    const update = updateSource(async () => status, tick);
    expect(await update.read(look())).toMatchObject([{ stamp: "2.0.0", action: { kind: "restart" } }]);
    expect(await update.read(look(false))).toEqual([]);
    expect(await update.read(look(null))).toBeNull();

    // A server that updates itself says nothing of one that goes in by itself, only what waits or went wrong.
    const itself = { ...status, install: { kind: "service-app" }, history: [], serviceApp: { downloaded: true, previous: null, mode: { mode: "nothing_lost" }, serviceAppOffered: null, host: { database: false } } } as UpdateStatus;
    const said = (over: Partial<UpdateStatus>) => updateSource(async () => ({ ...itself, ...over }), tick).read(look());
    expect(await said({})).toEqual([]);
    expect(await said({ serviceApp: { ...itself.serviceApp!, host: { database: true } } })).toMatchObject([{ action: { kind: "restart" }, body: "It changes the database, so it waits for you." }]);
    const ended = { version: "2.0.0", from: "1.0.0", at: "2026-12-28T10:00:00Z", ok: false, failedStep: "after", error: "It went back.", backup: null, selfTest: null };
    expect(await said({ state: "rolled_back", history: [ended] })).toMatchObject([{ tone: "stopped", title: "Warpcore didn't update", body: "It went back.", action: { path: "/settings/about" } }]);

    const glance = async () => ({
      app: "Synapse", workspace: "workspace", locked: false, state: { dot: "urgent", words: "Needs a fix" }, handled: 0, devices: [],
      for_you: [
        { tone: "review", kind: "fixes", title: "4 fixes to review", detail: "Drafted by Synapse", count: 4, link: "sy-app://health?show=upkeep" },
        { tone: "urgent", kind: "broken", title: "2 files are broken", detail: "In the workspace" },
        { tone: "review", kind: "signin", title: "Linear signs out soon", detail: "", ends_at: 1_798_000_000 },
      ],
    });
    const synapse = synapseSource(glance, async () => true, tick);
    expect(await synapse.read(look())).toMatchObject([
      { id: "fixes", tone: "soon", count: 4, action: { kind: "synapse", item: "fixes", link: "sy-app://health?show=upkeep" } },
      { id: "broken", tone: "stopped", action: { link: null } },
    ]);
    expect(await synapse.read(look(false))).toEqual([]);
    expect(await synapseSource(glance, async () => false, tick).read(look())).toMatchObject([{}, {}, { title: "Linear signs out", dueAt: new Date(1_798_000_000_000) }]);
  });

  it("the monitor's urgent flags, not what it paused", async () => {
    const seen = { paused: [{ taskId: "t" }], flagged: [{ issueId: "MON-1", title: "Loops", severity: "urgent" }, { issueId: "MON-2", title: "Slow", severity: "next_review" }] } as unknown as MonitorAttention;
    expect(await monitorSource(async () => seen).read(look())).toMatchObject([{ id: "urgent", title: "Loops", count: 1, action: { kind: "review" } }]);
    // Several open the same review, so they're one notification that says how many.
    seen.flagged.unshift({ ...seen.flagged[0]!, issueId: "MON-3", title: "Stuck" });
    expect(await monitorSource(async () => seen).read(look())).toMatchObject([{ stamp: "MON-3", title: "2 urgent problems to triage", body: "The newest: Stuck", count: 2 }]);
  });

  it("an automation that didn't run, until it does", async () => {
    const [it] = await db.insert(automations).values({ ownerSub: "ana", kind: "task", title: "Weekly check", schedule: {} as never, lastOutcome: "skipped", lastRunAt: now }).returning();
    await db.insert(automationRuns).values({ automationId: it!.id, ownerSub: "ana", outcome: "skipped", message: "Missed its time.", at: now, seenAt: now });
    const source = automationSource(db);
    expect(await source.read(look())).toMatchObject([{ title: "Weekly check didn't run", body: "Missed its time.", seenAt: null, action: { kind: "run", automationId: it!.id } }]);
    await db.update(automations).set({ lastOutcome: "started" }).where(eq(automations.id, it!.id));
    expect(await source.read(look())).toEqual([]);
  });

  it("tasks and imports that finished since the tray began", async () => {
    const at = (minutes: number) => new Date(new Date(START).getTime() + minutes * 60_000);
    const [loud] = await db.insert(projects).values({ ownerSub: "ana", name: "Warpcore", folder: "w" }).returning();
    const [quiet] = await db.insert(projects).values({ ownerSub: "ana", name: "Quiet", folder: "q", notify: "nothing" }).returning();
    const task = (title: string, projectId: string, endedAt: Date, over = {}) => ({ ownerSub: "ana", projectId, title, instructions: "", plan: [], alias: "a", spendCapUsd: "1", state: "done" as const, endedAt, updatedAt: endedAt, seenAt: at(-60), ...over });
    await db.insert(tasks).values([task("New", loud!.id, at(5)), task("Seen", loud!.id, at(4), { seenAt: at(6) }), task("Old", loud!.id, at(-5)), task("Hushed", quiet!.id, at(5)), task("Accepted", loud!.id, at(5), { resolution: "applied" })]);
    expect(await taskSource(db).read(look())).toMatchObject([{ title: "New finished", body: "Warpcore", seenAt: null }, { title: "Seen finished", seenAt: at(6) }]);

    await db.insert(imports).values([
      { ownerSub: "ana", source: "claude", state: "done", finishedAt: at(3), counts: { projects: 1, chats: 12, artifacts: 2, files: 1, failed: 0 } },
      { ownerSub: "ana", source: "agents", state: "failed", finishedAt: at(2), error: "The upload is gone." },
    ]);
    expect(await importSource(db).read(look())).toMatchObject([
      { tone: "info", title: "Claude import finished", body: "1 project, 12 chats and 3 files brought in." },
      { tone: "soon", title: "Agent apps import stopped", body: "The upload is gone." },
    ]);
  });
});
