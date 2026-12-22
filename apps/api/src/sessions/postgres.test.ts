import { resolve } from "node:path";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { connect } from "../db/client";
import { createSessionStore } from "./store";

// Real Postgres over real connections, through the production driver and start-up path. PGlite has
// one connection, so only this can show two writers don't collide. CI provides a throwaway server.
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("on a real Postgres server", () => {
  it("migrates twice without harm, and numbers simultaneous writers without a gap", async () => {
    const migrations = resolve(import.meta.dirname, "../../drizzle");
    await connect(url!, migrations);
    const { db } = await connect(url!, migrations);
    await db.execute(sql`truncate sessions cascade`);
    const store = createSessionStore(db);
    const session = await store.create("alice", { partition: "personal" });

    await Promise.all(Array.from({ length: 50 }, (_, i) => store.append("alice", session.id, { role: "user", content: `${i}` })));

    const messages = await store.messages("alice", session.id);
    expect(messages!.map((m) => m.seq)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    expect((await store.get("alice", session.id))!.lastSeq).toBe(50);
  }, 60_000);
});
