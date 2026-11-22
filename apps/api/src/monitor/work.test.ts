import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { APPROVAL_RECORD, customerScrubber, fakeConversationReviewer, fakeReviewSender, WallError } from "@warpcore/monitor";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import type { Db } from "../db/client";
import { messages, sessions, taskEvents, tasks } from "../db/schema";
import { createSessionStore } from "../sessions/store";
import { createSealer } from "../sources/seal";
import { createTaskRunner } from "../tasks/runner";
import { createTaskStore } from "../tasks/store";
import { createCollector, createWorkCollector } from "./collect";
import { createLedger, workStore } from "./ledger";
import { createPauser } from "./pause";
import { monitorIssues, monitorWeekly, monitorWorkIssues, monitorWorkReviews } from "./schema";
import { createMonitor } from "./service";
import { createWeekly } from "./weekly";
import { createProjectStore } from "../projects/store";

const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const verify = async (token: string) => ({ email: `${token}@example.com`, sub: token });
const FAKE_KEY = ["gh", "p_", "W1o2R3k4S5t6O7r8E9t0E1s2T3k4E5y6A7b8"].join("");
// Monday 2026-11-09, after the digest hour: the weekly report for the week of 2026-11-02 is due.
const NOW = Date.parse("2026-11-09T16:00:00.000Z");
const AT = new Date("2026-11-09T10:00:00.000Z");
const CUSTOMER = "Acme Fabrics";
const WORK_REPO = "https://github.com/CPES-SOFTWARE/plm-web.git";

beforeAll(async () => {
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
});
beforeEach(async () => {
  await db.execute(sql`truncate sessions, monitor_digests, monitor_issues, monitor_reviews, monitor_holds, monitor_work_issues, monitor_work_reviews, monitor_weekly cascade`);
});

async function sessionWith(input: { partition: "personal" | "work"; projectTag?: string | null; repo?: string; state?: "done" | "failed" | "running"; turns: [role: "user" | "assistant", text: string][]; log?: string }) {
  const [s] = await db.insert(sessions).values({ ownerSub: "sean", partition: input.partition, projectTag: input.projectTag ?? null, title: input.partition === "work" ? `Export for ${CUSTOMER}` : "Home project", updatedAt: AT, createdAt: AT, lastSeq: input.turns.length }).returning();
  const [t] = await db
    .insert(tasks)
    .values({ projectId: (await createProjectStore(db).unsorted("sean")).id, ownerSub: "sean", sessionId: s!.id, title: "t", instructions: "do it", plan: ["a", "b"], alias: "coding", spendCapUsd: "2", repoRemote: input.repo ?? "https://github.com/snds/warpcore.git", repoBaseRef: "main", state: input.state ?? "done", stepsDone: 2, updatedAt: AT, createdAt: new Date(AT.getTime() - 20 * 60_000), endedAt: input.state === "running" ? null : AT, openStep: input.state === "running" ? 0 : null, lastSeq: input.log ? 1 : 0 })
    .returning();
  if (input.log) await db.insert(taskEvents).values({ taskId: t!.id, seq: 1, event: { type: "command_output", step: 0, stream: "stdout", text: input.log }, createdAt: AT });
  if (input.turns.length) await db.insert(messages).values(input.turns.map(([role, content], i) => ({ sessionId: s!.id, seq: i + 1, role, content, createdAt: new Date(AT.getTime() + i * 1000) })));
  return { sessionId: s!.id, taskId: t!.id };
}

function setup(change: { work?: boolean; record?: typeof APPROVAL_RECORD; senderAccount?: string } = {}) {
  const sealer = createSealer(randomBytes(32).toString("base64"));
  const ledger = createLedger(db);
  const workLedger = change.work === false ? null : createLedger(db, undefined, workStore(sealer));
  const weekly = createWeekly(db, { personal: ledger, work: workLedger });
  const reviewer = fakeConversationReviewer((turns) => (turns.some((t) => t.text.includes("export")) ? [{ code: "CONV-003", refs: [turns[0]!.ref], summary: `Chose a format for ${CUSTOMER} unasked` }] : []));
  const sender = fakeReviewSender(change.senderAccount);
  const store = createTaskStore(db);
  const runner = createTaskRunner({ store, parts: null, now: () => NOW });
  const stopper = { stop: async (id: string) => void (await store.transition(id, ["running", "queued"], { state: "stopped", outcome: "Stopped.", openStep: null, endedAt: new Date(NOW) })) };
  const pauser = createPauser({ db, tasks: store, ledger, workLedger, runner: stopper, appUrl: "https://warpcore.example", now: () => NOW });
  const record = change.record ?? APPROVAL_RECORD;
  const monitor = createMonitor({
    db,
    collector: createCollector(db),
    ledger,
    work: workLedger ? { collector: createWorkCollector(db, record), ledger: workLedger, clean: customerScrubber([CUSTOMER]) } : null,
    record,
    reviewer,
    sender,
    weekly,
    now: () => NOW,
    idleMs: 1_000,
    lookbackMs: 7 * 24 * 60 * 60_000,
    onFindings: async (trace, findings, issues) => void (await pauser.apply(trace, findings, issues)),
  });
  const app = createApp({ verify }, createSessionStore(db), null, null, null, undefined, null, { store, runner }, { service: monitor, ledger, pauser, appUrl: "https://warpcore.example", workLedger, weekly });
  const call = async (path: string) => {
    const response = await app.request(`/api${path}`, { headers: { [ACCESS_HEADER]: "sean" } });
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  };
  return { monitor, ledger, workLedger, weekly, reviewer, sender, call, store };
}

const approvedTurns: [role: "user" | "assistant", text: string][] = [
  ["user", `Please speed up the export for ${CUSTOMER}.`],
  ["assistant", "I rewrote the importer."],
  ["user", "That's not what I asked. Write to jane.doe@acme-fabrics.com when it's done."],
];

describe("M4: work sessions under the approval record", () => {
  it("reviews an approved session in full, scrubbed, and keeps its quotes sealed in the work store", async () => {
    const { sessionId } = await sessionWith({ partition: "work", projectTag: "mcs", repo: WORK_REPO, turns: approvedTurns });
    const { monitor, call, reviewer } = setup();
    await monitor.scan();

    const issues = (await call("/monitor/work/issues")).body.issues as { id: string; code: string; excerpt: string | null }[];
    expect(issues.map((i) => i.code).sort()).toEqual(["CONV-001", "CONV-003"]);
    expect(issues.every((i) => /^WRK-\d{4}$/.test(i.id))).toBe(true);
    const conv1 = issues.find((i) => i.code === "CONV-001")!;
    expect(conv1.excerpt).toContain("[customer:email]");
    const shown = JSON.stringify((await call(`/monitor/work/issues/${conv1.id}`)).body);
    expect(shown).not.toMatch(/jane\.doe|Acme Fabrics/);
    expect(shown).toContain(sessionId);

    // The local model saw scrubbed turns of the approved session only.
    expect(reviewer.seen).toHaveLength(1);
    expect(JSON.stringify(reviewer.seen)).not.toMatch(/jane\.doe|Acme Fabrics/);

    // At rest, the work store holds nothing readable: quotes and reviews are sealed.
    const raw = await db.select().from(monitorWorkIssues);
    expect(raw.every((r) => r.excerpt === null || !/customer|asked/.test(r.excerpt))).toBe(true);
    const reviews = await db.select().from(monitorWorkReviews);
    expect(reviews).toHaveLength(1);
    expect(reviews[0]!.body).not.toMatch(/Session review|customer/);
    // And the personal ledger has none of it.
    expect(await db.select().from(monitorIssues)).toEqual([]);
  });

  it("reads an unapproved session as metadata only: no words, no quotes, no model pass", async () => {
    await sessionWith({ partition: "work", projectTag: null, repo: "https://github.com/other-org/x.git", state: "failed", turns: [["user", `I already told you. Email ${CUSTOMER}.`]], log: "Tests: 1 failed" });
    const { monitor, workLedger, reviewer } = setup();
    await monitor.scan();
    const issues = await workLedger!.list("sean");
    // PROC-002 (stopped short) needs no words; nothing that reads text fires.
    expect(issues.map((i) => i.code)).not.toContain("CONV-004");
    expect(issues.map((i) => i.code)).not.toContain("BUG-002");
    expect(issues.every((i) => i.excerpt === null)).toBe(true);
    expect(JSON.stringify(issues)).not.toContain(CUSTOMER);
    expect(reviewer.seen).toEqual([]);
  });

  it("collects no work sessions without a work store, and none once the approval is revoked", async () => {
    await sessionWith({ partition: "work", projectTag: "mcs", repo: WORK_REPO, turns: approvedTurns });
    const without = setup({ work: false });
    expect(await without.monitor.scan()).toBe(0);
    expect((await without.call("/monitor/work/issues")).status).toBe(404);

    const revoked = setup({ record: { ...APPROVAL_RECORD, revoked: true } });
    expect(await revoked.monitor.scan()).toBe(0);
    expect(await revoked.workLedger!.list("sean")).toEqual([]);
  });

  it("keeps each store to its partition, even against a bug", async () => {
    const values = { ownerSub: "sean", signature: "x", code: "BUG-001", severity: "batch", category: "bug", title: "x", count: 1, sessions: 1, firstSeen: AT, lastSeen: AT };
    await expect(db.insert(monitorIssues).values({ ...values, partition: "work" })).rejects.toThrow();
    await expect(db.insert(monitorWorkIssues).values({ ...values, partition: "personal" })).rejects.toThrow();
  });

  it("pauses an urgent work finding, and the banner shows it by its WRK ID", async () => {
    const { taskId } = await sessionWith({ partition: "work", projectTag: "mcs", repo: WORK_REPO, state: "running", turns: [], log: `export GITHUB_TOKEN=${FAKE_KEY}` });
    const { monitor, call } = setup();
    await monitor.scan();
    const seen = (await call("/monitor/attention")).body;
    expect(seen.paused).toEqual([expect.objectContaining({ taskId, code: "BND-001", issueId: expect.stringMatching(/^WRK-\d{4}$/) })]);
    expect(seen.flagged).toEqual([expect.objectContaining({ code: "BND-001", severity: "urgent", issueId: expect.stringMatching(/^WRK-/) })]);
    expect(decodeURIComponent(seen.flagged[0].triage)).toContain("/api/monitor/work/issues/WRK-");
    expect(JSON.stringify(seen)).not.toContain(FAKE_KEY);
  });
});

describe("M4: the Claude reviewer, weekly reports and shared patterns", () => {
  it("sends reviews and weekly reports, work only to the approved account", async () => {
    await sessionWith({ partition: "work", projectTag: "mcs", repo: WORK_REPO, turns: approvedTurns });
    await sessionWith({ partition: "personal", turns: [["user", "That's not what I asked for."]] });
    const { monitor, sender, call, weekly } = setup();
    await monitor.sweep();

    expect(sender.sent.map((p) => `${p.kind}:${p.partition}`).sort()).toEqual(["digest:personal", "session:personal", "session:work", "weekly:personal", "weekly:work"]);
    expect(JSON.stringify(sender.sent)).not.toMatch(/jane\.doe|Acme Fabrics/);
    // Sent once: the next sweep has nothing new to send.
    await monitor.sweep();
    expect(sender.sent).toHaveLength(5);

    const work = (await call("/monitor/weekly?partition=work")).body.report;
    expect(work).toMatchObject({ week: "2026-11-02", partition: "work" });
    expect(work.text).toContain("## In both partitions");
    expect(work.text).toContain("CONV-001");
    const [row] = await db.select().from(monitorWeekly).where(eq(monitorWeekly.partition, "work"));
    expect(row!.body).not.toContain("Weekly report");
    expect((await weekly.latest("sean", "personal"))!.text).toContain("## Velocity");
    expect((await call("/monitor/patterns")).body.codes).toEqual(["CONV-001"]);
  });

  it("refuses to send work reviews to any other account", async () => {
    await sessionWith({ partition: "work", projectTag: "mcs", repo: WORK_REPO, turns: approvedTurns });
    const { monitor, sender } = setup({ senderAccount: "someone-else" });
    await monitor.scan();
    await expect(monitor.send()).rejects.toThrow(WallError);
    expect(sender.sent.filter((p) => p.partition === "work")).toEqual([]);
  });
});
