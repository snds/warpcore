import { createECDH } from "node:crypto";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../db/client";
import { automationRuns, automations, projects, pushDevices, pushKey, tasks } from "../db/schema";
import { createSealer } from "../sources/seal";
import { createPush, wordsFor } from "./push";

const sealer = createSealer(Buffer.alloc(32, 7).toString("base64"));
const APPLE = "https://web.push.apple.com/";
const device = (name: string) => ({ endpoint: APPLE + name, keys: { p256dh: createECDH("prime256v1").generateKeys("base64url"), auth: Buffer.alloc(16, 3).toString("base64url") } });
const later = (seconds: number) => new Date(Date.now() + seconds * 1000);

let db: Db;
let sent: string[];
let answer: number;
const fetchFn = vi.fn(async (url: string | URL | Request) => {
  sent.push(String(url).replace(APPLE, ""));
  return new Response(null, { status: answer });
});
const make = () => createPush({ db, sealer, fetchFn: fetchFn as unknown as typeof fetch });

beforeEach(async () => {
  const pg = drizzle(new PGlite());
  await migrate(pg, { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
  db = pg as unknown as Db;
  sent = [];
  answer = 201;
  fetchFn.mockClear();
});

async function task(ownerSub: string, over: { notify?: "needs_you" | "nothing" | "needs_you_and_done"; state?: "running" | "needs_you" } = {}) {
  const [project] = await db.insert(projects).values({ ownerSub, name: `P ${Math.random()}`, folder: `p-${Math.random()}`, notify: over.notify ?? "needs_you" }).returning();
  const [row] = await db.insert(tasks).values({ ownerSub, projectId: project!.id, title: "Fix the door", instructions: "x", plan: [], alias: "a", spendCapUsd: "1", state: over.state ?? "running" }).returning();
  return row!.id;
}
const becomes = (id: string, state: "needs_you" | "failed" | "done") => db.update(tasks).set({ state, updatedAt: later(0) }).where(eq(tasks.id, id));

describe("notifications", () => {
  it("tells the person once, on their own devices only", async () => {
    const push = make();
    await push.add("ana", device("ana-phone"));
    await push.add("ben", device("ben-phone"));
    const id = await task("ana");
    await push.look();
    expect(sent).toEqual([]);
    await becomes(id, "needs_you");
    await push.look();
    await push.look();
    expect(sent).toEqual(["ana-phone"]);
  });

  it("says nothing about what already waited, was seen, or was asked to stay quiet", async () => {
    const push = make();
    await push.add("ana", device("a"));
    await task("ana", { state: "needs_you" });
    const seen = await task("ana");
    const quiet = await task("ana", { notify: "nothing" });
    const done = await task("ana");
    await push.look();
    await db.update(tasks).set({ state: "needs_you", updatedAt: later(0), seenAt: later(1) }).where(eq(tasks.id, seen));
    await becomes(quiet, "failed");
    await becomes(done, "done");
    await push.look();
    expect(sent).toEqual([]);
  });

  it("sends a reminder, and only once", async () => {
    const push = make();
    await push.add("ana", device("a"));
    const [it] = await db.insert(automations).values({ ownerSub: "ana", kind: "reminder", title: "Water", schedule: {} as never }).returning();
    await push.look();
    await db.insert(automationRuns).values({ automationId: it!.id, ownerSub: "ana", outcome: "reminded", message: "Water the plants", at: later(1) });
    await push.look();
    await push.look();
    expect(sent).toEqual(["a"]);
  });

  it("forgets a device its push service says is gone, and keeps one that only failed", async () => {
    const push = make();
    await push.add("ana", device("a"));
    const [first, second] = [await task("ana"), await task("ana")];
    await push.look();
    answer = 500;
    await becomes(first!, "failed");
    await push.look();
    expect(await db.select().from(pushDevices)).toHaveLength(1);
    answer = 410;
    await becomes(second!, "failed");
    await push.look();
    expect(await db.select().from(pushDevices)).toHaveLength(0);
  });

  it("keeps addresses and its key sealed, one row a device, and one key across restarts", async () => {
    const push = make();
    const phone = device("secret-address");
    await push.add("ana", phone);
    await push.add("ana", phone);
    const rows = await db.select().from(pushDevices);
    expect(rows).toHaveLength(1);
    expect(Buffer.from(rows[0]!.deviceSealed).toString("latin1")).not.toContain("secret-address");
    expect(await make().publicKey()).toBe(await push.publicKey());
    expect(Buffer.from((await db.select().from(pushKey))[0]!.privateSealed).toString("latin1")).not.toContain('"d"');
  });

  it("refuses an address that isn't a push service, and removes only the person's own", async () => {
    const push = make();
    expect(await push.add("ana", { ...device("x"), endpoint: "https://10.0.0.1/x" })).toBe("refused");
    await push.add("ana", device("a"));
    await push.remove("ben", `${APPLE}a`);
    expect(await db.select().from(pushDevices)).toHaveLength(1);
    await push.remove("ana", `${APPLE}a`);
    expect(await db.select().from(pushDevices)).toHaveLength(0);
  });

  it("offers nothing without a key to seal with", async () => {
    expect(await createPush({ db, sealer: null }).publicKey()).toBeNull();
  });

  it("keeps a work task's words to itself, and says a finish only where that's asked for", () => {
    const base = { id: "1", title: "Secret plan", work: true, done: false };
    const asks = wordsFor({ ...base, state: "needs_you", waiting: { kind: "question", question: "Which client?" } });
    expect(asks).toEqual({ title: "Warpcore has a question", body: "From a work project", path: "/tasks/1", tag: "task:1" });
    expect(wordsFor({ ...base, state: "done", waiting: null })).toBeNull();
    expect(wordsFor({ ...base, state: "done", waiting: null, done: true })?.title).toBe("Work done");
    expect(wordsFor({ ...base, work: false, state: "needs_you", waiting: { kind: "proposal", summary: "x" } })).toMatchObject({ title: "Changes to review", body: "Secret plan", path: "/tasks/1/review" });
  });
});

describe("what stopped working in the tray", () => {
  it("is sent; anything less waits in the tray", async () => {
    const row = (id: string, tone: "stopped" | "soon") => ({ id, tone, title: id, body: "" });
    const look = vi.fn(async () => [row("red", "stopped"), row("amber", "soon")] as never);
    const push = createPush({ db, sealer, tray: { look }, fetchFn: fetchFn as unknown as typeof fetch });
    await push.add("ana", device("a"));
    await push.look();
    await push.look();
    expect(look).toHaveBeenCalledTimes(1);
    expect(look).toHaveBeenCalledWith({ sub: "ana", owner: null });
    expect(sent).toEqual(["a"]);
  });
});
