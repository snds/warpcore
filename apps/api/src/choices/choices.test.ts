import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { Hono } from "hono";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AccessVariables } from "../access";
import type { Db } from "../db/client";
import { appSettings } from "../db/schema";
import { choiceRoutes, type ChoicesThere } from "./routes";
import { createChoiceStore, joinChoices } from "./store";

let db: Db;
let time = Date.parse("2026-12-30T12:00:00Z");
const later = (minutes: number) => void (time += minutes * 60_000);
beforeAll(async () => {
  const client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
  db = drizzle(client) as unknown as Db;
}, 60_000);
beforeEach(async () => void (await db.delete(appSettings)));

const mac = { id: "mac-00000001", name: "MacBook Pro", kind: "computer" as const };
const phone = { id: "phone-000001", name: "iPhone", kind: "phone" as const };
const store = () => createChoiceStore(db, () => time);

describe("a person's choices, the same on their devices", () => {
  it("joins what each side changed, and keeps the one already there when both did", () => {
    const base = { theme: "light", size: "small", old: "x" };
    expect(joinChoices(base, { theme: "dark", size: "small", old: "x" }, { theme: "light", size: "large" })).toEqual({ both: { theme: "dark", size: "large" }, lost: {} });
    expect(joinChoices(base, { ...base, theme: "dark" }, { ...base, theme: "system" })).toEqual({ both: { ...base, theme: "dark" }, lost: { theme: "system" } });
    expect(joinChoices({}, { theme: "dark" }, {})).toEqual({ both: { theme: "dark" }, lost: {} });
    expect(joinChoices({}, {}, JSON.parse('{"__proto__":"x","constructor":"y"}'))).toMatchObject({ both: { constructor: "y" } });
  });

  it("brings one device's change to the next, and says who made it", async () => {
    const it = store();
    const first = await it.join("ana", mac, {}, { "app/theme": "dark" });
    expect(await it.join("ana", phone, {}, {})).toEqual(first);
    expect(await it.choices("bo")).toEqual({});
    const { devices, changes } = await it.kept("ana");
    expect(devices.map((one) => one.name)).toEqual(["iPhone", "MacBook Pro"]);
    expect(changes).toMatchObject([{ device: "MacBook Pro", changes: { "app/theme": [null, "dark"] } }]);
  });

  it("takes one change after another at the same thing as one", async () => {
    const it = store();
    const a = await it.join("ana", mac, {}, { size: "small" });
    later(10);
    const b = await it.join("ana", mac, a, { size: "default" });
    later(1);
    const c = await it.join("ana", mac, b, { size: "large" });
    expect((await it.kept("ana")).changes.map((one) => one.changes.size)).toEqual([["small", "large"], [null, "small"]]);
    await it.join("ana", mac, c, { size: "small" });
    expect((await it.kept("ana")).changes).toHaveLength(1);
  });

  it("keeps what didn't win, so it can be gone back to", async () => {
    const it = store();
    const base = await it.join("ana", mac, {}, { theme: "light", size: "small" });
    later(10);
    await it.join("ana", mac, base, { ...base, theme: "dark" });
    later(10);
    expect(await it.join("ana", phone, base, { ...base, theme: "system" })).toEqual({ theme: "dark", size: "small" });
    const { changes } = await it.kept("ana");
    expect(changes.slice(0, 2)).toMatchObject([{ device: "MacBook Pro", changes: { theme: ["system", "dark"] } }, { device: "iPhone", changes: { theme: ["dark", "system"] } }]);
    expect(await it.back("ana", changes[1]!.id, phone)).toEqual({ theme: "system", size: "small" });
    // The very first, from before anything else: going back is itself a change that can be gone back from.
    expect(await it.back("ana", changes.at(-1)!.id, phone)).toEqual({ theme: "light", size: "small" });
    expect((await it.kept("ana")).changes).toHaveLength(changes.length + 2);
    expect(await it.back("ana", "nothing", phone)).toBeNull();
    expect(await it.back("bo", changes[1]!.id, phone)).toBeNull();
  });

  it("counts two devices asking at once, and keeps only so much", async () => {
    const it = store();
    await Promise.all([it.join("ana", mac, {}, { a: "1" }), it.join("ana", phone, {}, { b: "2" })]);
    expect(await it.choices("ana")).toEqual({ a: "1", b: "2" });
    let base = await it.choices("ana");
    for (let i = 0; i < 55; i++) {
      later(10);
      base = await it.join("ana", mac, base, { ...base, a: `n${i}` });
    }
    expect((await it.kept("ana")).changes).toHaveLength(50);
    const big = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`big${i}`, "x".repeat(190_000)]));
    await expect(it.join("ana", mac, base, { ...base, ...big })).rejects.toThrow();
    expect(await it.choices("ana")).toEqual(base);
  });

  it("answers over the API, and in the desktop app names the computer and asks the server for the list", async () => {
    const asked: string[] = [];
    const page = (there: ChoicesThere) =>
      new Hono<{ Variables: AccessVariables }>()
        .use("*", async (c, next) => {
          c.set("identity", { email: "ana@example.com", sub: "ana" });
          await next();
        })
        .route("/", choiceRoutes(store(), there));
    const send = (method: string, body: unknown) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await page(null).request("/", send("PUT", { device: mac, base: {} }))).status).toBe(400);
    const theirs = { devices: [], changes: [] };
    let up = true;
    const app = page({ computer: "Studio", device: () => "this-one", sync: async () => undefined, ask: async (path) => (asked.push(path), up ? theirs : null) });
    expect(await (await app.request("/", send("PUT", { device: mac, base: {}, mine: { theme: "dark" } }))).json()).toEqual({ choices: { theme: "dark" } });
    expect(await (await app.request("/")).json()).toEqual({ ...theirs, here: "this-one" });
    up = false;
    const own = (await (await app.request("/")).json()) as { changes: { id: string; device: string }[] };
    expect(own.changes).toMatchObject([{ device: "Studio" }]);
    expect((await app.request("/back", send("POST", { to: own.changes[0]!.id, device: mac }))).status).toBe(200);
    expect((await app.request("/back", send("POST", { to: "gone", device: mac }))).status).toBe(404);
    expect(asked).toContain("/sync/choices/back");
  });
});
