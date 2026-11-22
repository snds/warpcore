import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import type { Db } from "../db/client";
import { messages, sessions, taskEvents, tasks } from "../db/schema";
import { createSessionStore } from "../sessions/store";
import { createCollector } from "./collect";
import { createLedger } from "./ledger";
import { monitorDigests } from "./schema";
import { createMonitor, digestWindow } from "./service";
import { createProjectStore } from "../projects/store";

const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const verify = async (token: string) => ({ email: `${token}@example.com`, sub: token });
/** Built from pieces so no scanner takes this test for a leak. */
const FAKE_KEY = ["gh", "p_", "Z9y8X7w6V5u4T3s2R1q0P9o8N7m6L5k4J3i2"].join("");
const NOW = Date.parse("2026-11-07T16:00:00.000Z");
const IN_WINDOW = new Date("2026-11-07T10:00:00.000Z");

beforeAll(async () => {
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
});

beforeEach(async () => {
  clock = NOW;
  await db.execute(sql`truncate sessions, monitor_digests, monitor_issues, monitor_reviews cascade`);
});

async function session(ownerSub: string, partition: "personal" | "work") {
  const [row] = await db.insert(sessions).values({ ownerSub, partition, title: "x", updatedAt: IN_WINDOW, createdAt: IN_WINDOW }).returning();
  return row!.id;
}

async function taskIn(sessionId: string, ownerSub: string, events: Record<string, unknown>[]) {
  const [row] = await db
    .insert(tasks)
    .values({ projectId: (await createProjectStore(db).unsorted(ownerSub)).id, ownerSub, sessionId, title: "t", instructions: "do it", plan: ["a", "b"], alias: "coding", spendCapUsd: "2", repoRemote: "https://github.com/snds/warpcore.git", repoBaseRef: "main", state: "failed", stepsDone: 1, updatedAt: IN_WINDOW })
    .returning();
  await db.insert(taskEvents).values(events.map((event, i) => ({ taskId: row!.id, seq: i + 1, event, createdAt: new Date(IN_WINDOW.getTime() + i * 1000) })));
  return row!.id;
}

let clock = NOW;

function setup() {
  const ledger = createLedger(db);
  const monitor = createMonitor({ db, collector: createCollector(db), ledger, now: () => clock, lookbackMs: 24 * 60 * 60_000 });
  const app = createApp({ verify }, createSessionStore(db), null, null, null, undefined, null, null, { service: monitor, ledger });
  const call = async (viewer: string, path: string, body?: unknown) => {
    const response = await app.request(`/api${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { [ACCESS_HEADER]: viewer, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };
  return { monitor, ledger, call };
}

describe("monitor M1", () => {
  it("finds what the rules find in a personal session, from its task events and turns", async () => {
    const id = await session("sean", "personal");
    await taskIn(id, "sean", [
      { type: "step_started", step: 0, title: "Install" },
      { type: "command_output", step: 0, stream: "stderr", text: "Error: ENOENT: no such file or directory, open 'pnpm-lock.yaml'" },
      { type: "failed", step: 0, message: "The task couldn't run.", retryable: false },
    ]);
    await db.insert(messages).values({ sessionId: id, seq: 1, role: "assistant", content: "half", status: "interrupted", alias: "chat", routing: "fallback", model: "hosted/glm", createdAt: IN_WINDOW });

    const { call } = setup();
    const found = await call("sean", `/monitor/sessions/${id}/findings`);
    expect(found.status).toBe(200);
    const codes = (found.body.findings as { code: string }[]).map((f) => f.code).sort();
    expect(codes).toEqual(["BUG-001", "BUG-004", "COST-002", "PATH-001", "PROC-002"]);
  });

  it("can't see someone else's session, or any work session", async () => {
    const mine = await session("sean", "personal");
    const work = await session("sean", "work");
    const { call } = setup();
    expect((await call("alex", `/monitor/sessions/${mine}/findings`)).status).toBe(404);
    expect((await call("sean", `/monitor/sessions/${work}/findings`)).status).toBe(404);
  });

  it("builds a daily digest from personal sessions only, with nothing from the work partition", async () => {
    const mine = await session("sean", "personal");
    await taskIn(mine, "sean", [{ type: "command_output", step: 0, stream: "stdout", text: `GITHUB_TOKEN=${FAKE_KEY}` }]);
    const work = await session("sean", "work");
    await taskIn(work, "sean", [{ type: "command_output", step: 0, stream: "stderr", text: "bash: secret-work-tool: command not found" }]);

    const { monitor, call } = setup();
    expect(await monitor.buildDigests()).toBe(1);
    const { body } = await call("sean", "/monitor/digest");
    const digest = body.digest as { day: string; text: string; urgent: number };
    expect(digest.day).toBe("2026-11-07");
    expect(digest.urgent).toBe(1);
    expect(digest.text).toContain("`BND-001` Secret in a log");
    expect(digest.text).not.toContain(FAKE_KEY);
    expect(digest.text).not.toContain("secret-work-tool");
  });

  it("builds a day's digest once, on the sweep after the digest hour", async () => {
    await session("sean", "personal");
    const { monitor } = setup();
    await monitor.sweep();
    await monitor.sweep();
    expect(await db.select().from(monitorDigests)).toHaveLength(1);
  });

  it("refuses a work row in its tables, whatever writes it", async () => {
    await expect(db.insert(monitorDigests).values({ ownerSub: "sean", partition: "work", day: "2026-11-07", body: "", items: 0, urgent: 0 })).rejects.toThrow();
  });

  it("covers the 24 hours up to the latest digest hour", () => {
    expect(digestWindow(Date.parse("2026-11-07T16:00:00Z"), 15)).toMatchObject({ day: "2026-11-07", from: new Date("2026-11-06T15:00:00Z"), to: new Date("2026-11-07T15:00:00Z") });
    expect(digestWindow(Date.parse("2026-11-07T14:59:00Z"), 15).day).toBe("2026-11-06");
  });
});

const notFound = (text: string) => ({ type: "command_output", step: 0, stream: "stderr", text: `Error: ENOENT: no such file or directory, open '${text}'` });

describe("monitor M2", () => {
  it("files one ledger issue for the same problem in two sessions, and reading again changes nothing", async () => {
    const a = await session("sean", "personal");
    const b = await session("sean", "personal");
    await taskIn(a, "sean", [notFound("docs/plan.md")]);
    await taskIn(b, "sean", [notFound("docs/plan.md")]);
    const { monitor, call } = setup();
    expect(await monitor.scan()).toBe(2);
    await monitor.scan();
    const issues = (await call("sean", "/monitor/issues")).body.issues as { id: string; code: string; count: number; sessions: number }[];
    const path = issues.filter((i) => i.code === "PATH-001");
    expect(path).toHaveLength(1);
    expect(path[0]).toMatchObject({ count: 2, sessions: 2 });
    expect(path[0]!.id).toMatch(/^MON-\d{4}$/);

    const detail = (await call("sean", `/monitor/issues/${path[0]!.id}`)).body as { links: { sessionId: string; ref: string }[] };
    expect(new Set(detail.links.map((l) => l.sessionId))).toEqual(new Set([a, b]));
    expect((await call("alex", `/monitor/issues/${path[0]!.id}`)).status).toBe(404);
  });

  it("raises a batch issue once it's in three sessions", async () => {
    for (let i = 0; i < 3; i++) await taskIn(await session("sean", "personal"), "sean", [notFound("x.md")]);
    const { monitor, ledger } = setup();
    await monitor.scan();
    expect((await ledger.list("sean")).find((i) => i.code === "PATH-001")?.severity).toBe("next_review");
  });

  it("reviews a session once it has ended, only for what's above batch", async () => {
    const quiet = await session("sean", "personal");
    await taskIn(quiet, "sean", [notFound("x.md")]);
    const loud = await session("sean", "personal");
    await taskIn(loud, "sean", [{ type: "command_output", step: 0, stream: "stderr", text: "Traceback (most recent call last):\n  boom" }]);
    const { monitor, call } = setup();
    await monitor.scan();
    expect((await call("sean", `/monitor/sessions/${quiet}/review`)).status).toBe(404);
    const review = (await call("sean", `/monitor/sessions/${loud}/review`)).body.review as { worst: string; text: string; issueIds: string[] };
    expect(review.worst).toBe("next_review");
    expect(review.text).toContain("`BUG-003` Crash");
    expect(review.issueIds).toHaveLength(1);
    await monitor.scan();
    expect(((await db.execute(sql`select count(*)::int as n from monitor_reviews`)) as unknown as { rows: { n: number }[] }).rows[0]).toMatchObject({ n: 1 });
  });

  it("waits to review a session that's still going", async () => {
    const id = await session("sean", "personal");
    const task = await taskIn(id, "sean", [{ type: "command_output", step: 0, stream: "stderr", text: "panic: runtime error" }]);
    await db.execute(sql`update tasks set state = 'running' where id = ${task}`);
    const { monitor, call } = setup();
    await monitor.scan();
    expect((await call("sean", `/monitor/sessions/${id}/review`)).status).toBe(404);
  });

  it("closes only on a receipt, releases its turns, and comes back as the same issue", async () => {
    const id = await session("sean", "personal");
    await taskIn(id, "sean", [notFound("a.md")]);
    const { monitor, call } = setup();
    await monitor.scan();
    const issues = (await call("sean", "/monitor/issues?status=open")).body.issues as { id: string; code: string }[];
    const issue = issues.find((i) => i.code === "PATH-001")!;
    expect((await call("sean", `/monitor/issues/${issue.id}/close`, {})).status).toBe(400);
    expect((await call("sean", `/monitor/issues/${issue.id}/notes`, { text: "Tried pointing the harness at docs/." })).status).toBe(200);
    const closed = await call("sean", `/monitor/issues/${issue.id}/close`, { kind: "check", detail: "PATH-001 quiet for a week" });
    expect(closed.body.issue).toMatchObject({ status: "closed", excerpt: null, receipt: { kind: "check", by: "sean@example.com" } });
    expect(((await call("sean", `/monitor/issues/${issue.id}`)).body as { links: unknown[] }).links).toEqual([]);

    const again = await session("sean", "personal");
    await taskIn(again, "sean", [notFound("a.md")]);
    await monitor.scan();
    const back = (await call("sean", `/monitor/issues/${issue.id}`)).body as { issue: { status: string; notes: { text: string }[] } };
    expect(back.issue.status).toBe("open");
    expect(back.issue.notes.map((n) => n.text)).toEqual(["Tried pointing the harness at docs/.", "Closed: check passed. PATH-001 quiet for a week", "Seen again after it closed."]);
  });

  it("puts only new or changed issues in the next digest", async () => {
    const id = await session("sean", "personal");
    await taskIn(id, "sean", [notFound("a.md")]);
    const { monitor, call } = setup();
    await monitor.buildDigests();
    expect(((await call("sean", "/monitor/digest")).body.digest as { items: number }).items).toBe(2);
    clock = NOW + 24 * 60 * 60_000;
    await db.execute(sql`update sessions set updated_at = ${new Date(clock - 2 * 60 * 60_000).toISOString()}`);
    await monitor.buildDigests();
    const next = (await call("sean", "/monitor/digest")).body.digest as { day: string; items: number; text: string };
    expect(next).toMatchObject({ day: "2026-11-08", items: 0 });
    expect(next.text).toContain("Nothing new.");
  });

  it("keeps work sessions out of the ledger", async () => {
    const work = await session("sean", "work");
    await taskIn(work, "sean", [notFound("work.md")]);
    const { monitor, ledger } = setup();
    await monitor.scan();
    expect(await ledger.list("sean")).toEqual([]);
    await expect(
      db.execute(sql`insert into monitor_issues (owner_sub, partition, signature, code, severity, category, title, count, sessions, first_seen, last_seen) values ('sean', 'work', 's', 'PATH-001', 'batch', 'pathing', 't', 1, 1, now(), now())`),
    ).rejects.toThrow();
  });
});
