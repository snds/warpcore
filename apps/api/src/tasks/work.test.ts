import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it } from "vitest";
import type { Db } from "../db/client";
import { tasks } from "../db/schema";
import { createSessionStore } from "../sessions/store";
import { createTaskStore, toTaskView } from "./store";

const request = { instructions: "Fix the build", alias: "coding", spendCapUsd: 2, policy: "auto", urgent: false, repo: { remote: "https://github.com/snds/warpcore.git", baseRef: "main" } } as const;

async function setup() {
  const client = new PGlite();
  const db = drizzle(client) as unknown as Db;
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
  const chat = await createSessionStore(db).create("sean", { title: "x", partition: "personal" });
  return { db, store: createTaskStore(db), chat };
}

describe("a task in the one state set (T1.4)", { timeout: 30_000 }, () => {
  it("carries its state, group and recap, derived on the server", async () => {
    const { store, chat } = await setup();
    const row = (await store.create("sean", chat.id, request))!;
    const found = (await store.get("sean", row.id))!;
    const view = toTaskView(found.task, found);
    expect(view.work).toMatchObject({ state: "draft", group: "quiet", unread: false, recap: { headline: "Fix the build", needsYou: "Start it when it looks right" } });
  });

  it("reads as unread once it changes, and as read again once its owner opens it", async () => {
    const { db, store, chat } = await setup();
    const row = (await store.create("sean", chat.id, request))!;
    // The runner moves it on: a question waits.
    await db
      .update(tasks)
      .set({ state: "needs_you", waiting: { kind: "question", question: "Which branch?", expiresAt: new Date(Date.now() + 60_000).toISOString() }, updatedAt: sql`now() + interval '1 second'` })
      .where(eq(tasks.id, row.id));
    let found = (await store.get("sean", row.id))!;
    expect(toTaskView(found.task, found).work).toMatchObject({ state: "waiting_on_you", group: "waiting_on_you", unread: true, recap: { needsYou: "Answer: Which branch?" } });

    expect(await store.markSeen("ana", row.id)).toBe(false);
    expect(await store.markSeen("sean", row.id)).toBe(true);
    found = (await store.get("sean", row.id))!;
    expect(toTaskView(found.task, found).work?.unread).toBe(false);
  });
});
