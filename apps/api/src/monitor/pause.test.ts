import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Notice } from "@warpcore/monitor";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import type { Db } from "../db/client";
import { sessions, taskEvents, tasks } from "../db/schema";
import { createSessionStore } from "../sessions/store";
import { createTaskRunner } from "../tasks/runner";
import { createTaskStore } from "../tasks/store";
import { createAlerts } from "./alerts";
import { createCollector } from "./collect";
import { createLedger } from "./ledger";
import { createPauser } from "./pause";
import { createMonitor } from "./service";
import { createProjectStore } from "../projects/store";

const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const verify = async (token: string) => ({ email: `${token}@example.com`, sub: token });
const FAKE_KEY = ["gh", "p_", "Q1w2E3r4T5y6U7i8O9p0A1s2D3f4G5h6J7k8"].join("");
const NOW = Date.parse("2026-11-07T16:00:00.000Z");
const AT = new Date(NOW - 60_000);
const QUESTION = { kind: "question" as const, question: "Can I install vitest?", expiresAt: new Date(NOW + 60_000).toISOString() };

beforeAll(async () => {
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
});
beforeEach(async () => {
  await db.execute(sql`truncate sessions, monitor_digests, monitor_issues, monitor_reviews, monitor_holds cascade`);
});

async function taskWith(change: Partial<typeof tasks.$inferInsert>, events: Record<string, unknown>[]) {
  const [s] = await db.insert(sessions).values({ ownerSub: "sean", title: "Repo work", updatedAt: AT }).returning();
  const [t] = await db
    .insert(tasks)
    .values({ projectId: (await createProjectStore(db).unsorted("sean")).id, ownerSub: "sean", sessionId: s!.id, title: "t", instructions: "do it", plan: ["a", "b"], alias: "coding", spendCapUsd: "2", repoRemote: "https://github.com/snds/warpcore.git", repoBaseRef: "main", updatedAt: AT, lastSeq: events.length, ...change })
    .returning();
  await db.insert(taskEvents).values(events.map((event, i) => ({ taskId: t!.id, seq: i + 1, event, createdAt: AT })));
  return { sessionId: s!.id, taskId: t!.id };
}

const leak = { type: "command_output", step: 0, stream: "stdout", text: `export GITHUB_TOKEN=${FAKE_KEY}` };

function setup() {
  const store = createTaskStore(db);
  const runner = createTaskRunner({ store, parts: null, now: () => NOW });
  const stops: string[] = [];
  // The stop path as the runner takes it: the run ends, and the task is stopped.
  const stopper = {
    stop: async (id: string) => {
      stops.push(id);
      await store.transition(id, ["running", "queued"], { state: "stopped", outcome: "Stopped.", openStep: null, endedAt: new Date(NOW) });
    },
  };
  const ledger = createLedger(db);
  const pauser = createPauser({ db, tasks: store, ledger, runner: stopper, appUrl: "https://warpcore.example", now: () => NOW });
  const sent: Notice[] = [];
  const alerts = createAlerts({ send: async (n) => void sent.push(n), appUrl: "https://warpcore.example", now: () => NOW });
  const monitor = createMonitor({
    db,
    collector: createCollector(db),
    ledger,
    now: () => NOW,
    onFindings: async (trace, findings, issues, changed) => {
      await pauser.apply(trace, findings, issues);
      await alerts.handle(trace.sessionId, changed);
    },
  });
  const app = createApp({ verify }, createSessionStore(db), null, null, null, undefined, null, { store, runner }, { service: monitor, ledger, pauser, appUrl: "https://warpcore.example" });
  const call = async (method: string, path: string) => {
    const response = await app.request(`/api${path}`, { method, headers: { [ACCESS_HEADER]: "sean", "content-type": "application/json" }, ...(method === "POST" ? { body: "{}" } : {}) });
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  };
  return { monitor, pauser, call, stops, sent, store, runner };
}

describe("monitor M3: pause", () => {
  it("holds a waiting question out of its timeout, shows it as needing you, and Go on puts it back", async () => {
    const { taskId, sessionId } = await taskWith({ state: "needs_you", waiting: QUESTION, checkpoint: { taskId: "x" } }, [leak, { type: "needs_input", step: 0, question: QUESTION.question }]);
    const { monitor, call, store } = setup();
    await monitor.scan();

    const shown = (await call("GET", `/tasks/${taskId}`)).body.task;
    expect(shown.state).toBe("needs_you");
    expect(shown.waiting).toMatchObject({ kind: "monitor", code: "BND-001", resumable: true, issueId: expect.stringMatching(/^MON-\d{4}$/) });
    expect(shown.waiting.triage).toMatch(/^claude:\/\/claude\.ai\/new\?q=/);
    expect(decodeURIComponent(shown.waiting.triage)).not.toContain(FAKE_KEY);
    expect((await call("GET", "/tasks?state=needs_you")).body.tasks).toHaveLength(1);
    expect(((await call("GET", "/sessions")).body.sessions as { id: string; needsYou: boolean }[]).find((s) => s.id === sessionId)?.needsYou).toBe(true);
    expect(await store.expiredQuestions(new Date(NOW + 10 * 60 * 60_000))).toEqual([]);

    expect((await call("POST", `/monitor/holds/${taskId}/release`)).status).toBe(200);
    const back = (await call("GET", `/tasks/${taskId}`)).body.task;
    expect(back.waiting).toMatchObject({ kind: "question", question: QUESTION.question, expiresInMs: 30 * 60_000 });
    // Released is final for that issue: the next sweep doesn't hold it again.
    await monitor.scan();
    expect((await call("GET", `/tasks/${taskId}`)).body.task.waiting.kind).toBe("question");
  });

  it("stops a running task now for a boundary finding, then holds it once its run has ended", async () => {
    const { taskId } = await taskWith({ state: "running", openStep: 0 }, [{ type: "step_started", step: 0, title: "Work" }, leak]);
    const { monitor, call, stops } = setup();
    await monitor.scan();
    expect(stops).toEqual([taskId]);
    const held = (await call("GET", `/tasks/${taskId}`)).body;
    expect(held.task).toMatchObject({ state: "needs_you", waiting: { kind: "monitor", resumable: false } });
    expect(held.trace.map((e: { event: { type: string; message?: string } }) => e.event.message ?? e.event.type)).toContainEqual(expect.stringMatching(/^Paused by the session monitor: BND-001 /));
    expect((await call("POST", `/monitor/holds/${taskId}/release`)).status).toBe(409);
    // Stop from the hold ends it, through the runner's own path.
    expect((await call("POST", `/tasks/${taskId}/stop`)).body.task.state).toBe("stopped");
  });

  it("waits for the step boundary on a loop", async () => {
    const loop = [1, 2, 3, 4].map(() => ({ type: "step_started", step: 0, title: "Install the dependencies" }));
    const { taskId } = await taskWith({ state: "running", openStep: 0 }, loop);
    const { monitor, pauser, stops } = setup();
    await monitor.scan();
    expect(stops).toEqual([]);
    await db.update(tasks).set({ openStep: null }).where(eq(tasks.id, taskId));
    await pauser.tick();
    expect(stops).toEqual([taskId]);
    await pauser.tick();
    expect((await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]).toMatchObject({ state: "needs_you", waiting: { kind: "monitor", code: "PROC-001", held: null } });
  });

  it("leaves tasks alone for anything below urgent", async () => {
    const { taskId } = await taskWith({ state: "running", openStep: 0 }, [{ type: "command_output", step: 0, stream: "stderr", text: "panic: oh no" }]);
    const { monitor, stops, call } = setup();
    await monitor.scan();
    expect(stops).toEqual([]);
    expect((await call("GET", `/tasks/${taskId}`)).body.task.state).toBe("working");
  });
});

describe("monitor M3: notices and triage", () => {
  it("pushes a new urgent issue once, with IDs and no session text", async () => {
    await taskWith({ state: "done" }, [leak]);
    const { monitor, sent } = setup();
    await monitor.scan();
    await monitor.scan();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ severity: "urgent", title: "Paused · Secret in a log", url: "https://warpcore.example" });
    expect(JSON.stringify(sent)).not.toContain(FAKE_KEY);
  });

  it("doesn't push batch issues", async () => {
    await taskWith({ state: "done" }, [{ type: "command_output", step: 0, stream: "stderr", text: "bash: foo: command not found" }]);
    const { monitor, sent } = setup();
    await monitor.scan();
    expect(sent).toEqual([]);
  });

  it("gives the banner what's paused and flagged, and marks a triage session opened", async () => {
    const { taskId, sessionId } = await taskWith({ state: "needs_you", waiting: QUESTION, checkpoint: { taskId: "x" } }, [leak]);
    await taskWith({ state: "done" }, [{ type: "command_output", step: 0, stream: "stderr", text: "bash: foo: command not found" }]);
    const { monitor, call } = setup();
    expect((await call("GET", "/monitor/attention")).body).toEqual({ paused: [], flagged: [] });
    await monitor.scan();

    const seen = (await call("GET", "/monitor/attention")).body;
    expect(seen.paused).toEqual([expect.objectContaining({ taskId, sessionId, code: "BND-001", resumable: true })]);
    // Batch issues wait for the weekly report, so only the urgent one raises the banner.
    expect(seen.flagged).toEqual([expect.objectContaining({ code: "BND-001", severity: "urgent", triageOpenedAt: null })]);
    expect(seen.flagged[0].triage).toMatch(/^claude:\/\/claude\.ai\/new\?q=/);
    expect(JSON.stringify(seen)).not.toContain(FAKE_KEY);

    const issueId = seen.flagged[0].issueId as string;
    expect((await call("POST", `/monitor/issues/${issueId}/triage/opened`)).status).toBe(200);
    expect((await call("POST", "/monitor/issues/MON-9999/triage/opened")).status).toBe(404);
    const after = (await call("GET", "/monitor/attention")).body;
    expect(after.flagged[0].triageOpenedAt).toBe(new Date(after.flagged[0].triageOpenedAt).toISOString());

    // Go on clears the pause; the issue stays flagged until it closes on a receipt.
    await call("POST", `/monitor/holds/${taskId}/release`);
    expect((await call("GET", "/monitor/attention")).body.paused).toEqual([]);
    await call("POST", `/monitor/issues/${issueId}/close`);
    expect((await call("GET", "/monitor/attention")).body.flagged).toHaveLength(1);
  });

  it("gives a triage prompt and Desktop links, and the Linear draft, for an issue", async () => {
    await taskWith({ state: "done" }, [leak]);
    const { monitor, call } = setup();
    await monitor.scan();
    const [issue] = (await call("GET", "/monitor/issues")).body.issues as { id: string }[];
    const triage = (await call("GET", `/monitor/issues/${issue!.id}/triage`)).body;
    expect(triage.prompt).toContain(`Triage ${issue!.id}`);
    expect(triage.prompt).toContain(`https://warpcore.example/api/monitor/issues/${issue!.id}`);
    expect(triage.links.code).toMatch(/^claude:\/\/code\/new\?q=/);
    const { draft } = (await call("GET", `/monitor/issues/${issue!.id}/linear`)).body;
    expect(draft).toMatchObject({ state: "Agent Needs Input", receipt: "AGENT HUMAN HOLD" });
    expect(draft.description).not.toContain(FAKE_KEY);
  });
});
