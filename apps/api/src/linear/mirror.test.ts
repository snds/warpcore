import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it } from "vitest";
import { WorkState } from "@warpcore/contracts";
import type { Db } from "../db/client";
import { linearLinks, projects, tasks } from "../db/schema";
import { createSessionStore } from "../sessions/store";
import { createTaskStore } from "../tasks/store";
import { fakeLinear } from "./fake";
import { createLinearMirror, taskMarker } from "./mirror";
import { AgentStatus, STATUS_OF } from "./port";

const request = { instructions: "Fix the build", alias: "coding", spendCapUsd: 2, policy: "auto", urgent: false, repo: { remote: "https://github.com/snds/warpcore.git", baseRef: "main" } } as const;

async function setup(owners = ["sean"]) {
  const client = new PGlite();
  const db = drizzle(client) as unknown as Db;
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
  const chat = await createSessionStore(db).create("sean", { title: "x", partition: "personal" });
  const store = createTaskStore(db);
  const linear = fakeLinear();
  let clock = Date.now();
  const mirror = createLinearMirror({ db, port: linear.port, owners, appUrl: "https://warpcore.example/", now: () => clock, since: new Date(Date.now() - 60_000) });
  const row = (await store.create("sean", chat.id, request))!;
  // Each change lands a second later than the last sync, as it would in real time.
  const move = async (change: Partial<typeof tasks.$inferInsert>) => {
    await db.update(tasks).set({ ...change, updatedAt: sql`now() + interval '1 second' * ${++bumps}` }).where(eq(tasks.id, row.id));
  };
  let bumps = 0;
  return { db, linear, mirror, row, move, tick: (ms: number) => (clock += ms) };
}

describe("the Linear mirror (T3)", { timeout: 30_000 }, () => {
  it("maps every Warpcore state to exactly one Agent status (TX14)", () => {
    for (const state of WorkState.options) expect(AgentStatus).toContain(STATUS_OF[state]);
  });

  it("files one issue per task, opens the app's session, and links back", async () => {
    const { linear, mirror, row } = await setup();
    expect(await mirror.sweep()).toEqual({ synced: 1, failed: 0 });
    const [issue] = [...linear.issues.values()];
    expect(issue).toMatchObject({ marker: taskMarker(row.id), title: "Fix the build", status: "todo" });
    expect(issue!.description).toContain(`https://warpcore.example/tasks/${row.id}`);
    // No instructions in Linear beyond the title.
    const [session] = [...linear.sessions.values()];
    expect(session!.links).toEqual([{ label: "Warpcore", url: `https://warpcore.example/tasks/${row.id}` }]);
    // A second sweep with no change sends nothing.
    const before = linear.calls.length;
    expect(await mirror.sweep()).toEqual({ synced: 0, failed: 0 });
    expect(linear.calls.length).toBe(before);
  });

  it("follows the task's state, sending only what changed", async () => {
    const { linear, mirror, move } = await setup();
    await mirror.sweep();
    await move({ state: "running", openStep: 0, plan: ["Read the logs", "Fix the import"] });
    await mirror.sweep();
    await move({ state: "needs_you", openStep: null, waiting: { kind: "question", question: "Which branch?", expiresAt: new Date(Date.now() + 60_000).toISOString() } });
    await mirror.sweep();
    await move({ state: "done", waiting: null, stepsDone: 2, resolution: "applied" });
    await mirror.sweep();

    const [issue] = [...linear.issues.values()];
    expect(issue!.history).toEqual(["todo", "working", "needs_input", "done"]);
    const [session] = [...linear.sessions.values()];
    expect(session!.activities.map((a) => a.kind)).toEqual(["thought", "thought", "elicitation", "response"]);
    expect(session!.activities[2]!.body).toContain("Answer: Which branch?");
    expect(session!.plan.map((s) => s.status)).toEqual(["completed", "completed"]);
  });

  it("waits and tries again when Linear can't be reached, and never files twice", async () => {
    const { linear, mirror, move, tick } = await setup();
    await mirror.sweep();
    await move({ state: "running", openStep: 0 });
    linear.fail(1);
    expect(await mirror.sweep()).toEqual({ synced: 0, failed: 1 });
    // Before the wait is over, it doesn't try.
    expect(await mirror.sweep()).toEqual({ synced: 0, failed: 0 });
    tick(31_000);
    expect(await mirror.sweep()).toEqual({ synced: 1, failed: 0 });
    expect(linear.issues.size).toBe(1);
    expect([...linear.issues.values()][0]!.status).toBe("working");
  });

  it("backs off a task whose first filing fails, without a row to keep it in", async () => {
    const { linear, mirror, tick } = await setup();
    linear.fail(1);
    expect(await mirror.sweep()).toEqual({ synced: 0, failed: 1 });
    expect(await mirror.sweep()).toEqual({ synced: 0, failed: 0 });
    tick(31_000);
    expect(await mirror.sweep()).toEqual({ synced: 1, failed: 0 });
    expect(linear.issues.size).toBe(1);
  });

  it("leaves other people's tasks, and tasks that finished before it saw them, alone", async () => {
    const off = await setup([]);
    expect(await off.mirror.sweep()).toEqual({ synced: 0, failed: 0 });
    const other = await setup(["ana"]);
    expect(await other.mirror.sweep()).toEqual({ synced: 0, failed: 0 });
    const everyone = await setup(["*"]);
    expect(await everyone.mirror.sweep()).toEqual({ synced: 1, failed: 0 });
    const ended = await setup();
    await ended.move({ state: "done", resolution: "applied" });
    await ended.mirror.sweep();
    expect(ended.linear.issues.size).toBe(0);
    expect(await ended.db.select().from(linearLinks)).toEqual([]);
    const old = await setup();
    await old.move({ createdAt: new Date(Date.now() - 3_600_000) });
    await old.mirror.sweep();
    expect(old.linear.issues.size).toBe(0);
  });

  it("files no new task from a project with Linear off, and keeps following one already filed", async () => {
    const off = await setup();
    await off.db.update(projects).set({ linear: false }).where(eq(projects.id, off.row.projectId));
    await off.mirror.sweep();
    expect(off.linear.issues.size).toBe(0);
    const filed = await setup();
    await filed.mirror.sweep();
    expect(filed.linear.issues.size).toBe(1);
    await filed.db.update(projects).set({ linear: false }).where(eq(projects.id, filed.row.projectId));
    await filed.move({ state: "running" });
    expect((await filed.mirror.sweep()).synced).toBe(1);
  });
});
