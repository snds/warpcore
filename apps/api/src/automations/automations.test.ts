import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it } from "vitest";
import type { Automation, AutomationRun, Schedule } from "@warpcore/contracts";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import type { Db } from "../db/client";
import { createProjectStore } from "../projects/store";
import { nextRun, zonedInstant } from "./schedule";
import { createSessionStore } from "../sessions/store";
import { checkinRunner } from "./checkin";
import { scheduledTaskRunner, STILL_GOING } from "./task-runner";
import { createTaskStore } from "../tasks/store";
import { type AutomationRuntime, createScheduler, MISSED } from "./scheduler";
import { setReminderTool } from "./chat-tool";
import { createAutomationStore } from "./store";

const MIGRATIONS = resolve(import.meta.dirname, "../../drizzle");

async function freshDb() {
  const client = new PGlite();
  const db = drizzle(client) as unknown as Db;
  await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
  return db;
}

const iso = (d: Date | null) => d?.toISOString() ?? null;

describe("nextRun (TH.6)", () => {
  const la = "America/Los_Angeles";

  it("a one-time schedule runs once, then never", () => {
    const s: Schedule = { repeat: "once", at: "2026-12-20T17:00:00.000Z" };
    expect(iso(nextRun(s, new Date("2026-12-01T00:00:00Z")))).toBe("2026-12-20T17:00:00.000Z");
    expect(nextRun(s, new Date("2026-12-20T17:00:00Z"))).toBeNull();
  });

  it("daily keeps its local time across a daylight-saving change", () => {
    const s: Schedule = { repeat: "daily", time: "09:00", timeZone: la };
    // 9 AM PDT is 16:00 UTC; after the 2026-11-01 change, 9 AM PST is 17:00 UTC.
    expect(iso(nextRun(s, new Date("2026-10-31T12:00:00Z")))).toBe("2026-10-31T16:00:00.000Z");
    expect(iso(nextRun(s, new Date("2026-10-31T16:00:00Z")))).toBe("2026-11-01T17:00:00.000Z");
  });

  it("weekdays skip the weekend", () => {
    const s: Schedule = { repeat: "weekdays", time: "08:00", timeZone: la };
    // Friday 2026-11-27, after 8 AM: next is Monday 2026-11-30.
    expect(iso(nextRun(s, new Date("2026-11-27T20:00:00Z")))).toBe("2026-11-30T16:00:00.000Z");
  });

  it("weekly lands on its weekday", () => {
    const s: Schedule = { repeat: "weekly", weekday: 1, time: "09:00", timeZone: la };
    expect(iso(nextRun(s, new Date("2026-11-26T00:00:00Z")))).toBe("2026-11-30T17:00:00.000Z");
  });

  it("monthly on the 31st uses a short month's last day", () => {
    const s: Schedule = { repeat: "monthly", day: 31, time: "10:00", timeZone: "UTC" };
    expect(iso(nextRun(s, new Date("2026-11-02T00:00:00Z")))).toBe("2026-11-30T10:00:00.000Z");
    expect(iso(nextRun(s, new Date("2026-12-01T00:00:00Z")))).toBe("2026-12-31T10:00:00.000Z");
  });

  it("a time the clocks skip moves forward by the gap, as calendars do", () => {
    // 2027-03-14 02:30 doesn't exist in Los Angeles: 02:00 PST jumps to 03:00 PDT. It runs at 03:30 PDT (10:30 UTC).
    expect(zonedInstant(2027, 3, 14, 2, 30, la).toISOString()).toBe("2027-03-14T10:30:00.000Z");
  });

  it("a time that happens twice takes the first", () => {
    // 2026-11-01 01:30 happens in PDT (08:30 UTC) and again in PST (09:30 UTC).
    expect(zonedInstant(2026, 11, 1, 1, 30, la).toISOString()).toBe("2026-11-01T08:30:00.000Z");
  });
});

describe("automations (TH.6)", { timeout: 30_000 }, () => {
  async function setup(start = "2026-11-26T12:00:00Z") {
    const db = await freshDb();
    let now = new Date(start);
    const clock = () => now;
    const store = createAutomationStore(db, clock);
    const projects = createProjectStore(db);
    const app = createApp({ verify: async (sub) => ({ email: `${sub}@example.com`, sub }) }, null as never, null, null, null, undefined, null, null, null, null, null, null, projects, null, null, store);
    const call = async (who: string, method: string, path: string, body?: unknown) => {
      const res = await app.request(`/api/automations${path === "/" ? "" : path}`, { method, headers: { [ACCESS_HEADER]: who, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: res.status, json: res.status === 204 ? null : ((await res.json()) as any) };
    };
    return { db, store, projects, call, setNow: (t: string) => (now = new Date(t)) };
  }

  const reminder = { kind: "reminder", title: "Re-sign the Linear app", instructions: "The Linear sign-in ends about Dec 25.", schedule: { repeat: "once", at: "2026-12-20T17:00:00Z" } };

  it("makes a reminder and plans its run", async () => {
    const { call } = await setup();
    const made = await call("sean", "POST", "/", reminder);
    expect(made.status).toBe(201);
    const a = made.json.automation as Automation;
    expect(a.nextRunAt).toBe("2026-12-20T17:00:00.000Z");
    expect(a.enabled).toBe(true);
    expect((await call("sean", "GET", "/")).json.automations).toHaveLength(1);
  });

  it("refuses kinds it can't run yet, with a plain reason", async () => {
    const { call } = await setup();
    const res = await call("sean", "POST", "/", { ...reminder, kind: "watch" });
    expect(res.status).toBe(400);
    expect(res.json.error.message).toMatch(/Reminders, check-ins and scheduled tasks are/);
  });

  it("keeps each person's automations to themselves", async () => {
    const { call } = await setup();
    const id = (await call("sean", "POST", "/", reminder)).json.automation.id;
    expect((await call("other", "GET", `/${id}`)).status).toBe(404);
    expect((await call("other", "PATCH", `/${id}`, { enabled: false })).status).toBe(404);
    expect((await call("other", "DELETE", `/${id}`)).status).toBe(404);
    expect((await call("other", "POST", `/${id}/run`)).status).toBe(404);
    expect((await call("other", "GET", "/")).json.automations).toHaveLength(0);
  });

  it("won't attach someone else's project", async () => {
    const { call, projects } = await setup();
    const theirs = await projects.ensure("other", "Theirs");
    expect((await call("sean", "POST", "/", { ...reminder, projectId: theirs.id })).status).toBe(400);
    const mine = await projects.ensure("sean", "Mine");
    expect((await call("sean", "POST", "/", { ...reminder, projectId: mine.id })).status).toBe(201);
  });

  it("pausing clears the next run; switching on plans it again", async () => {
    const { call } = await setup();
    const id = (await call("sean", "POST", "/", { ...reminder, schedule: { repeat: "daily", time: "09:00", timeZone: "UTC" } })).json.automation.id;
    expect((await call("sean", "PATCH", `/${id}`, { enabled: false })).json.automation.nextRunAt).toBeNull();
    expect((await call("sean", "PATCH", `/${id}`, { enabled: true })).json.automation.nextRunAt).toBe("2026-11-27T09:00:00.000Z");
  });

  it("the scheduler fires a due reminder once, and Home can see it until it's seen", async () => {
    const { call, store, setNow } = await setup();
    const id = (await call("sean", "POST", "/", reminder)).json.automation.id;
    const scheduler = createScheduler({ store, log: () => {} });
    expect(await scheduler.tick()).toBe(0);
    setNow("2026-12-20T17:00:30Z");
    expect(await scheduler.tick()).toBe(1);
    expect(await scheduler.tick()).toBe(0);
    const a = (await call("sean", "GET", `/${id}`)).json.automation as Automation;
    expect(a.lastOutcome).toBe("reminded");
    expect(a.nextRunAt).toBeNull();
    const runs = (await call("sean", "GET", "/runs?unseen=true")).json.runs as AutomationRun[];
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ title: "Re-sign the Linear app", message: "The Linear sign-in ends about Dec 25.", outcome: "reminded" });
    expect((await call("other", "POST", `/runs/${runs[0]!.id}/seen`)).status).toBe(404);
    expect((await call("sean", "POST", `/runs/${runs[0]!.id}/seen`)).status).toBe(204);
    expect((await call("sean", "GET", "/runs?unseen=true")).json.runs).toHaveLength(0);
    expect((await call("sean", "GET", "/runs")).json.runs).toHaveLength(1);
  });

  it("waits while its project is inactive, and runs once it's active again (TH.3)", async () => {
    const { call, store, setNow, projects } = await setup();
    const harbour = await projects.ensure("sean", "Harbour");
    await call("sean", "POST", "/", { ...reminder, projectId: harbour.id });
    await projects.update("sean", harbour.id, { archived: true });
    setNow("2026-12-20T17:00:30Z");
    const scheduler = createScheduler({ store, log: () => {} });
    expect(await scheduler.tick()).toBe(0);
    await projects.update("sean", harbour.id, { archived: false });
    expect(await scheduler.tick()).toBe(1);
  });

  it("a repeating reminder plans its next run after firing", async () => {
    const { call, store, setNow } = await setup();
    const id = (await call("sean", "POST", "/", { ...reminder, schedule: { repeat: "daily", time: "09:00", timeZone: "UTC" } })).json.automation.id;
    setNow("2026-11-27T09:00:05Z");
    await createScheduler({ store, log: () => {} }).tick();
    expect((await call("sean", "GET", `/${id}`)).json.automation.nextRunAt).toBe("2026-11-28T09:00:00.000Z");
  });

  it("skips a repeating run it missed by over an hour, already seen, and plans the next one (no backlog)", async () => {
    const { call, store, setNow } = await setup();
    const id = (await call("sean", "POST", "/", { ...reminder, schedule: { repeat: "daily", time: "09:00", timeZone: "UTC" } })).json.automation.id;
    setNow("2026-11-27T11:30:00Z");
    await createScheduler({ store, log: () => {} }).tick();
    const a = (await call("sean", "GET", `/${id}`)).json.automation as Automation;
    expect(a.lastOutcome).toBe("skipped");
    expect(a.nextRunAt).toBe("2026-11-28T09:00:00.000Z");
    expect((await call("sean", "GET", "/runs?unseen=true")).json.runs).toHaveLength(0);
    expect((await call("sean", "GET", "/runs")).json.runs[0]).toMatchObject({ outcome: "skipped", message: MISSED });
  });

  it("two sweeps at once record a run only once", async () => {
    const { call, store, setNow } = await setup();
    await call("sean", "POST", "/", reminder);
    setNow("2026-12-20T17:01:00Z");
    const [a, b] = [createScheduler({ store, log: () => {} }), createScheduler({ store, log: () => {} })];
    const ran = (await Promise.all([a.tick(), b.tick()])).reduce((x, y) => x + y, 0);
    expect(ran).toBe(1);
    expect((await call("sean", "GET", "/runs")).json.runs).toHaveLength(1);
  });

  it("Run now runs it without using up its scheduled slot", async () => {
    const { call } = await setup();
    const id = (await call("sean", "POST", "/", reminder)).json.automation.id;
    const res = await call("sean", "POST", `/${id}/run`);
    expect(res.status).toBe(200);
    expect(res.json.run.outcome).toBe("reminded");
    expect(res.json.automation.nextRunAt).toBe("2026-12-20T17:00:00.000Z");
  });

  it("deleting removes it and its runs", async () => {
    const { call } = await setup();
    const id = (await call("sean", "POST", "/", reminder)).json.automation.id;
    await call("sean", "POST", `/${id}/run`);
    expect((await call("sean", "DELETE", `/${id}`)).status).toBe(204);
    expect((await call("sean", "GET", "/runs")).json.runs).toHaveLength(0);
  });
});

describe("check-ins (TH.6)", { timeout: 30_000 }, () => {
  async function setup(started: { reply: unknown } | { refused: string } = { reply: {} }) {
    const db = await freshDb();
    let now = new Date("2026-11-26T12:00:00Z");
    const store = createAutomationStore(db, () => now);
    const sessions = createSessionStore(db);
    const asked: { sessionId: string; alias: string }[] = [];
    const runtime: AutomationRuntime = {
      checkin: checkinRunner({
        sessions,
        replies: { start: async (_owner, sessionId, alias) => (asked.push({ sessionId, alias }), started) },
        alias: () => "general",
      }),
    };
    return { store, sessions, runtime, asked, setNow: (t: string) => (now = new Date(t)) };
  }
  const checkin = { kind: "checkin" as const, title: "Morning check-in", instructions: "What moved overnight, and what needs me today?", schedule: { repeat: "daily" as const, time: "08:00", timeZone: "UTC" }, enabled: true };

  it("asks its question in a new chat and links the run to it", async () => {
    const { store, sessions, runtime, asked, setNow } = await setup();
    await store.create("sean", checkin);
    setNow("2026-11-27T08:00:10Z");
    expect(await createScheduler({ store, runtime, log: () => {} }).tick()).toBe(1);
    const [row] = await store.runs("sean");
    expect(row!.run).toMatchObject({ outcome: "asked", message: checkin.instructions });
    const sessionId = row!.run.sessionId!;
    expect(asked).toEqual([{ sessionId, alias: "general" }]);
    const messages = await sessions.messages("sean", sessionId, { after: 0 });
    expect(messages?.map((m) => [m.role, m.content])).toEqual([["user", checkin.instructions]]);
    expect((await sessions.get("sean", sessionId))?.title).toBe("Morning check-in");
  });

  it("records a failed run, with the reason, when the chat refuses", async () => {
    const { store, runtime, setNow } = await setup({ refused: "unknown_alias" });
    await store.create("sean", checkin);
    setNow("2026-11-27T08:00:10Z");
    await createScheduler({ store, runtime, log: () => {} }).tick();
    const [row] = await store.runs("sean");
    expect(row!.run).toMatchObject({ outcome: "failed", message: "No model is connected, so the check-in couldn't ask." });
  });

  it("fails plainly when nothing can run check-ins", async () => {
    const { store, setNow } = await setup();
    await store.create("sean", checkin);
    setNow("2026-11-27T08:00:10Z");
    await createScheduler({ store, runtime: {}, log: () => {} }).tick();
    const [row] = await store.runs("sean");
    expect(row!.run.outcome).toBe("failed");
  });
});

describe("set_reminder chat tool (TH.7)", { timeout: 30_000 }, () => {
  async function tool(now = "2026-11-26T19:00:00Z") {
    const db = await freshDb();
    const clock = () => new Date(now);
    const store = createAutomationStore(db, clock);
    return { store, t: setReminderTool({ store, clock }) };
  }
  const call = { ownerSub: "sean", sessionId: "00000000-0000-4000-8000-000000000009", identity: null };

  it("tells the model the time now, each time it's offered", async () => {
    const { t } = await tool();
    expect(t.description).toContain("2026-11-26T19:00:00.000Z");
    expect(t.description).toMatch(/Never start a task/);
  });

  it("makes a one-time Reminder, not a task", async () => {
    const { t, store } = await tool();
    const out = JSON.parse(await t.run(JSON.stringify({ what: "Check the chili", at: "2026-11-27T08:00:00-08:00" }), call));
    expect(out).toMatchObject({ set: true, what: "Check the chili", nextRunAt: "2026-11-27T16:00:00.000Z" });
    const [row] = await store.list("sean");
    expect(row).toMatchObject({ kind: "reminder", title: "Check the chili", enabled: true });
  });

  it("makes a repeating one in the person's time zone", async () => {
    const { t } = await tool();
    const out = JSON.parse(await t.run(JSON.stringify({ what: "Stand-up notes", repeat: "weekdays", time: "08:30", timeZone: "America/Los_Angeles" }), call));
    expect(out.set).toBe(true);
    expect(out.nextRunAt).toBe("2026-11-27T16:30:00.000Z");
  });

  it("refuses a time that's passed, and says what time it is", async () => {
    const { t, store } = await tool();
    const out = JSON.parse(await t.run(JSON.stringify({ what: "Too late", at: "2026-11-26T08:00:00-08:00" }), call));
    expect(out).toMatchObject({ set: false, reason: "That time has already passed.", now: "2026-11-26T19:00:00.000Z" });
    expect(await store.list("sean")).toHaveLength(0);
  });

  it("says what's missing when the time can't be read", async () => {
    const { t } = await tool();
    expect(JSON.parse(await t.run(JSON.stringify({ what: "x" }), call)).reason).toMatch(/needs `at`/);
    expect(JSON.parse(await t.run(JSON.stringify({ what: "x", repeat: "daily", time: "08:00" }), call)).reason).toMatch(/timeZone/);
    expect(JSON.parse(await t.run("not json", call)).set).toBe(false);
  });
});

describe("scheduled tasks (TH.6)", { timeout: 30_000 }, () => {
  async function setup(branchOf?: (sub: string, remote: string) => Promise<string | null>) {
    const db = await freshDb();
    let now = new Date("2026-11-26T12:00:00Z");
    const store = createAutomationStore(db, () => now);
    const sessions = createSessionStore(db);
    const tasks = createTaskStore(db);
    const started: string[] = [];
    const runtime: AutomationRuntime = { task: scheduledTaskRunner({ ...(branchOf && { branchOf }), sessions, store: tasks, runner: { start: async (id: string) => void started.push(id) } as never, lastTaskId: (id) => store.lastTaskId(id) }) };
    const app = createApp({ verify: async (sub) => ({ email: `${sub}@example.com`, sub }) }, null as never, null, null, null, undefined, null, null, null, null, null, null, null, null, null, store, runtime);
    const call = async (method: string, path: string, body?: unknown) => {
      const res = await app.request(`/api/automations${path}`, { method, headers: { [ACCESS_HEADER]: "sean", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: res.status, json: (await res.json().catch(() => null)) as any };
    };
    return { store, tasks, started, runtime, call, setNow: (t: string) => (now = new Date(t)) };
  }
  const weekly = { kind: "task", title: "Weekly dependency check", instructions: "Update minor versions, run the tests, open a PR.", repo: "https://github.com/snds/unicron", spendCapUsd: 2, schedule: { repeat: "weekly", weekday: 1, time: "09:00", timeZone: "UTC" } };

  it("waits for an OK before its first run, and starts nothing", async () => {
    const { call, store, runtime, started, setNow } = await setup();
    const made = (await call("POST", "", weekly)).json.automation;
    expect(made).toMatchObject({ approved: false, repo: "https://github.com/snds/unicron", spendCapUsd: 2 });
    setNow("2026-11-30T09:00:10Z");
    await createScheduler({ store, runtime, log: () => {} }).tick();
    const [row] = await store.runs("sean");
    expect(row!.run.outcome).toBe("needs_approval");
    expect(started).toHaveLength(0);
  });

  it("works from the branch its repo starts from", async () => {
    const { call, tasks } = await setup(async (sub, remote) => (sub === "sean" && remote.endsWith("/unicron") ? "trunk" : null));
    const id = (await call("POST", "", weekly)).json.automation.id;
    const { taskId } = (await call("POST", `/${id}/approve`)).json.run;
    expect((await tasks.get("sean", taskId))?.task).toMatchObject({ repoBaseRef: "trunk" });
  });

  it("Approve says yes and starts it once now, on the Board", async () => {
    const { call, started, tasks } = await setup();
    const id = (await call("POST", "", weekly)).json.automation.id;
    const res = await call("POST", `/${id}/approve`);
    expect(res.status).toBe(200);
    expect(res.json.automation.approved).toBe(true);
    expect(res.json.run).toMatchObject({ outcome: "started" });
    expect(started).toEqual([res.json.run.taskId]);
    const task = (await tasks.get("sean", res.json.run.taskId))?.task;
    expect(task).toMatchObject({ repoRemote: "https://github.com/snds/unicron", sessionId: res.json.run.sessionId });
  });

  it("never overlaps itself: while its last task is open, the next run is skipped", async () => {
    const { call, store, runtime, tasks, setNow } = await setup();
    const id = (await call("POST", "", weekly)).json.automation.id;
    const first = (await call("POST", `/${id}/approve`)).json.run.taskId as string;
    await tasks.transition(first, ["planned"], { state: "running" });
    setNow("2026-11-30T09:00:10Z");
    await createScheduler({ store, runtime, log: () => {} }).tick();
    expect((await store.runs("sean"))[0]!.run).toMatchObject({ outcome: "skipped", message: STILL_GOING });
    await tasks.transition(first, ["running"], { state: "done" });
    setNow("2026-12-07T09:00:10Z");
    await createScheduler({ store, runtime, log: () => {} }).tick();
    expect((await store.runs("sean"))[0]!.run.outcome).toBe("started");
  });

  it("changing what it does asks again", async () => {
    const { call } = await setup();
    const id = (await call("POST", "", weekly)).json.automation.id;
    await call("POST", `/${id}/approve`);
    expect((await call("PATCH", `/${id}`, { enabled: false })).json.automation.approved).toBe(true);
    expect((await call("PATCH", `/${id}`, { instructions: "Something else" })).json.automation.approved).toBe(false);
  });
});
