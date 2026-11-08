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
import { monitorDigests } from "./schema";
import { createMonitor, digestWindow } from "./service";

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
  await db.execute(sql`truncate sessions, monitor_digests cascade`);
});

async function session(ownerSub: string, partition: "personal" | "work") {
  const [row] = await db.insert(sessions).values({ ownerSub, partition, title: "x", updatedAt: IN_WINDOW, createdAt: IN_WINDOW }).returning();
  return row!.id;
}

async function taskIn(sessionId: string, ownerSub: string, events: Record<string, unknown>[]) {
  const [row] = await db
    .insert(tasks)
    .values({ ownerSub, sessionId, title: "t", instructions: "do it", plan: ["a", "b"], alias: "coding", spendCapUsd: "2", repoRemote: "https://github.com/snds/warpcore.git", repoBaseRef: "main", state: "failed", stepsDone: 1, updatedAt: IN_WINDOW })
    .returning();
  await db.insert(taskEvents).values(events.map((event, i) => ({ taskId: row!.id, seq: i + 1, event, createdAt: new Date(IN_WINDOW.getTime() + i * 1000) })));
  return row!.id;
}

function setup() {
  const monitor = createMonitor({ db, collector: createCollector(db), now: () => NOW });
  const app = createApp({ verify }, createSessionStore(db), null, null, null, undefined, null, null, monitor);
  const call = async (viewer: string, path: string) => {
    const response = await app.request(`/api${path}`, { headers: { [ACCESS_HEADER]: viewer } });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };
  return { monitor, call };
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
