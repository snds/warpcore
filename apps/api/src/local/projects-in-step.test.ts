import { resolve } from "node:path";
import { eq } from "drizzle-orm";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../db/client";
import { projects as table } from "../db/schema";
import { projectRoutes } from "../projects/routes";
import { createProjectStore, type ProjectStore } from "../projects/store";
import { Hono } from "hono";
import type { AccessVariables } from "../access";
import { joinProjects, type Pair } from "./projects-in-step";

let db: Db;
let store: ProjectStore;
beforeAll(async () => {
  const client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
  db = drizzle(client) as unknown as Db;
  store = createProjectStore(db);
}, 60_000);

let pairs: Pair[] = [];
beforeEach(async () => {
  await db.delete(table);
  pairs = [];
});

/** Two people's rows in one database stand for the two sides. The server's is asked over its real routes. */
const [HERE, THERE] = ["local", "ana"];
const app = () =>
  new Hono<{ Variables: AccessVariables }>()
    .use("*", async (c, next) => {
      c.set("identity", { email: "ana@example.com", sub: THERE });
      await next();
    })
    .route("/projects", projectRoutes(store));
let sent: string[] = [];
const join = async () => {
  sent = [];
  pairs = await joinProjects({
    store,
    sub: HERE,
    pairs,
    ask: async (path, send) => {
      if (send) sent.push(`${send.method} ${JSON.stringify(send.body)}`);
      const res = await app().request(path, send ? { method: send.method, headers: { "content-type": "application/json" }, body: JSON.stringify(send.body) } : undefined);
      return res.status === 404 || res.status === 409 ? null : res.json();
    },
  });
};
const names = async (sub: string) => (await store.list(sub)).map((it) => it.name);
const one = async (sub: string, name: string) => (await store.list(sub, { archived: true })).find((it) => it.name === name)!;
const make = async (sub: string, name: string, over = {}) => {
  const made = await store.ensure(sub, name);
  if (Object.keys(over).length > 0) await store.update(sub, made.id, over);
  return made;
};
const REPO = { remote: "https://github.com/ana/garden", baseRef: "main" };

describe("projects here and on the person's server", () => {
  it("each side gets what the other has, and one name is one project", async () => {
    await make(HERE, "Garden", { repos: [REPO], defaultRepo: REPO.remote });
    await make(HERE, "Mac only", { context: { kind: "folder", path: "/Users/ana/secret-place" } });
    await make(THERE, "garden", { instructions: "Metric units.", icon: "home" });
    await make(THERE, "Phone only");
    await store.unsorted(HERE);
    await join();
    expect((await names(THERE)).sort()).toEqual(["Mac only", "Phone only", "garden"].sort());
    expect((await names(HERE)).sort()).toEqual(["Mac only", "Phone only", "Unsorted", "garden"].sort());
    for (const side of [HERE, THERE]) expect(await one(side, "garden")).toMatchObject({ instructions: "Metric units.", icon: "home", repos: [REPO], defaultRepo: REPO.remote });
    // A folder on one computer means nothing on another, so it isn't told.
    expect(sent.join()).not.toContain("secret-place");
    expect((await one(HERE, "Mac only")).contextPath).toBe("/Users/ana/secret-place");
    // Together already: nothing more to say.
    await join();
    expect(sent).toEqual([]);
  });

  it("joins changes made on both sides while apart", async () => {
    const [mine] = [await make(HERE, "Garden")];
    await join();
    const theirs = await one(THERE, "Garden");
    await store.update(HERE, mine.id, { name: "Allotment", swatch: 3 });
    await store.update(THERE, theirs.id, { instructions: "Metric units.", swatch: 5 });
    await join();
    for (const side of [HERE, THERE]) expect(await one(side, "Allotment")).toMatchObject({ instructions: "Metric units.", swatch: 5 });
  });

  it("makes one inactive where the other side deleted it, and never brings it back by itself", async () => {
    const mine = await make(HERE, "Deleted there");
    const gone = await make(HERE, "Deleted here");
    await join();
    await store.remove(THERE, (await one(THERE, "Deleted there")).id);
    await store.remove(HERE, gone.id);
    await join();
    expect((await store.get(HERE, mine.id))!.archivedAt).not.toBeNull();
    expect((await one(THERE, "Deleted here")).archivedAt).not.toBeNull();
    // Made active again, it stays on its own side.
    await store.update(HERE, mine.id, { archived: false });
    await join();
    expect(await names(HERE)).toEqual(["Deleted there"]);
    expect(await names(THERE)).toEqual([]);
  });

  it("keeps both names when one is taken on the other side, and carries on with the rest", async () => {
    const a = await make(HERE, "A");
    await make(HERE, "B");
    await join();
    await store.update(HERE, a.id, { name: "C" });
    await store.ensure(THERE, "C");
    await join();
    expect((await names(THERE)).sort()).toEqual(["A", "B", "C"]);
    expect(await names(HERE)).toContain("C");
  });

  it("fills a server set up again from nothing, instead of putting everything here away", async () => {
    await make(HERE, "A");
    await make(HERE, "B");
    await join();
    await db.delete(table).where(eq(table.ownerSub, THERE));
    await join();
    expect(await names(HERE)).toEqual(["A", "B"]);
    expect(await names(THERE)).toEqual(["A", "B"]);
  });
});
