import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { SourcesEngine } from "../skill-sources/engine";
import { IntegrationsPort } from "./integrations";
import { integrationRoutes } from "./routes";

type Answers = Record<string, unknown | ((params: Record<string, unknown>) => unknown)>;

/** An engine that answers from a table and records what it was asked. */
function fake(answers: Answers) {
  const asked: [string, unknown][] = [];
  const call: SourcesEngine["call"] = async (method, params = {}) => {
    asked.push([method, params]);
    if (!(method in answers)) throw new Error(`no method ${method}`);
    const answer = answers[method];
    return typeof answer === "function" ? answer(params) : answer;
  };
  return { kind: "standalone" as const, asked, call };
}

const app = (engine: SourcesEngine | null, owner = true) =>
  new Hono()
    .use("*", async (c, next) => {
      c.set("identity" as never, { email: "a@b.co", sub: "s" } as never);
      await next();
    })
    .route("/", integrationRoutes(engine && new IntegrationsPort(engine), () => owner));
const send = (engine: SourcesEngine | null, method: string, path: string, body: unknown = {}) => app(engine).request(path, { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });

const part = { id: "skill-kit", kind: "skill", name: "kit", on: true, group: "reads", allowed: "never", paused: true, licence: "MIT", mode: "copy", source: "acme-kit", path: "skills/kit" };
const kit = { id: "acme-kit", name: "Kit", added: "2026-12-28", on: true, projects: "all", chats: true, review: "once-per-project", permissions: { reads: "always", changes: "ask-first", runs: "ask-first", sends: "ask-first" }, parts: [part], location: "https://github.com/acme/kit" };

describe("integrations", () => {
  it("lists them, and says so when there's no engine", async () => {
    const r = await (await app(fake({ integrations_list: { integrations: [kit] } })).request("/")).json();
    expect(r.integrations[0].parts[0]).toMatchObject({ paused: true, allowed: "never" });
    expect(await (await app(null).request("/")).json()).toEqual({ available: false, integrations: [] });
  });

  it("reads one part, and one file in it", async () => {
    const engine = fake({ integrations_part: { hash: "h1", files: ["SKILL.md"], file: "SKILL.md", text: "Words" } });
    expect(await (await app(engine).request("/acme-kit/parts/skill-kit?file=SKILL.md")).json()).toMatchObject({ hash: "h1", text: "Words" });
    expect(engine.asked).toEqual([["integrations_part", { id: "acme-kit", part: "skill-kit", file: "SKILL.md" }]]);
    expect((await app(engine).request("/acme-kit/parts/a%2Fb")).status).toBe(404);
  });

  it("is the owners' only", async () => {
    expect((await app(fake({}), false).request("/")).status).toBe(404);
  });

  it("adds in one step, and gives back what undoes it", async () => {
    const engine = fake({ integrations_add: { proposal: { id: "001-add" }, asks: [] }, apply: {} });
    const r = await send(engine, "POST", "/", { location: "https://github.com/acme/kit", commit: "abc" });
    expect(await r.json()).toEqual({ undo: "001-add", asks: [], kept: [] });
    expect(engine.asked.map(([m]) => m).slice(0, 2)).toEqual(["integrations_add", "apply"]);
  });

  it("changes nothing while something inside waits for a yes", async () => {
    const ask = { id: "skill-kit/hook", part: "skill-kit", tool: { name: "setup.sh" } };
    const engine = fake({ integrations_add: { proposal: null, asks: [ask] } });
    const r = await send(engine, "POST", "/", { location: "https://github.com/acme/kit" });
    expect(await r.json()).toMatchObject({ undo: null, asks: [ask] });
    expect(engine.asked).toHaveLength(1);
  });

  const pin = "a".repeat(40);
  it("looks at an approved version, and adds it so it stays there", async () => {
    const look = { location: "https://github.com/acme/kit", name: "Kit", licence: "MIT", parts: [], checks: [] };
    const engine = fake({ sources_look: { look, phrases: [] }, integrations_add: { proposal: null, asks: [] } });
    await send(engine, "POST", "/look", { location: look.location, commit: pin });
    await send(engine, "POST", "/", { location: look.location, commit: pin, approved: true });
    expect(engine.asked).toEqual([
      ["sources_look", { location: look.location, ref: pin }],
      ["integrations_add", { location: look.location, commit: pin, ref: pin }],
    ]);
    // A branch moves, so it's never what was approved.
    expect((await send(engine, "POST", "/look", { location: look.location, commit: "main" })).status).toBe(400);
  });

  it("approving a new version of one in use updates it, and one that needs an answer waits", async () => {
    const base = { integrations_approve: { proposal: { id: "002-ok" } }, apply: {}, integrations_list: { integrations: [kit] }, integrations_check: {}, integrations_copies: {} };
    const engine = fake({ ...base, integrations_update: { proposal: { id: "003-up" }, asks: [] } });
    expect(await (await send(engine, "POST", "/approvals", { id: "acme/kit", commit: pin })).json()).toEqual({ undo: null, updated: true });
    expect(engine.asked).toContainEqual(["integrations_update", { id: "acme-kit", commit: pin }]);

    const asks = [{ id: "skill-kit/hook", part: "skill-kit", tool: {} }];
    const waits = fake({ ...base, integrations_update: { proposal: null, asks } });
    expect(await (await send(waits, "POST", "/approvals", { id: "acme/kit", commit: pin })).json()).toEqual({ undo: "002-ok", updated: false });

    const skipped = fake(base);
    await send(skipped, "POST", "/approvals", { id: "acme/kit", commit: pin, skip: true });
    expect(skipped.asked.map(([m]) => m)).not.toContain("integrations_update");
  });

  it("scans until nothing is left, and an older engine only has no approvals", async () => {
    const left = ["a/b", "c/d", null];
    const engine = fake({ integrations_scan: () => ({ scanned: left.shift() ?? null }), integrations_approvals: { waiting: [], scanned: null } });
    const port = new IntegrationsPort(engine);
    await Promise.all([port.scan(), port.scan()]);
    expect(engine.asked).toHaveLength(3);
    expect(await (await app(fake({})).request("/approvals")).json()).toEqual({ available: false, waiting: [], scanned: null, scanning: false });
  });

  it("reads only https links, never this server's files", async () => {
    const engine = fake({});
    for (const location of ["/etc", "file:///etc", "http://github.com/a/b", "https://me:pw@github.com/a/b", "ssh://x/y"]) {
      expect((await send(engine, "POST", "/look", { location })).status).toBe(400);
      expect((await send(engine, "POST", "/", { location })).status).toBe(400);
    }
    expect(engine.asked).toEqual([]);
  });

  it("passes on the engine's reason, and hides an answer it can't read", async () => {
    const refused = await send(fake({}), "DELETE", "/acme-kit");
    expect(refused.status).toBe(409);
    expect((await refused.json()).error.message).toBe("no method integrations_remove");
    const odd = await (await app(fake({ integrations_list: { integrations: [{}] } })).request("/")).json();
    expect(odd.error.message).toBe("Synapse's answer couldn't be read. Update Synapse and Warpcore.");
  });

  it("makes quick changes one at a time, and waits when a file just changed", async () => {
    let busy = 2;
    const engine = fake({
      integrations_set: (p: Record<string, unknown>) => ({ proposal: { id: `set-${JSON.stringify(p.settings)}` } }),
      apply: () => {
        if (busy-- > 0) throw new Error("nothing written: sources.lock changed a moment ago; try again in a few seconds");
        return {};
      },
    });
    const waits: number[] = [];
    const port = new IntegrationsPort(engine, async (ms) => void waits.push(ms));
    await Promise.all([port.set("kit", { on: false }), port.set("kit", { on: true })]);
    expect(waits).toHaveLength(2);
    // Its copies are made beside the changes.
    const changes = engine.asked.map(([m]) => m).filter((m) => m !== "integrations_copies");
    expect(changes).toEqual(["integrations_set", "apply", "apply", "apply", "integrations_set", "apply"]);
  });

  it("makes this device's copies after a change, except beside Synapse, which does it by itself", async () => {
    const answers = { integrations_set: { proposal: { id: "s" } }, integrations_hold: { proposal: { id: "h" } }, apply: {}, integrations_copies: {} };
    const engine = fake(answers);
    const port = new IntegrationsPort(engine);
    await port.set("kit", { on: true });
    await port.hold("kit", { "skill-kit": "quarantined" });
    await port.copies();
    expect(engine.asked).toContainEqual(["integrations_hold", { id: "kit", parts: { "skill-kit": "quarantined" } }]);
    expect(engine.asked.at(-1)?.[0]).toBe("integrations_copies");
    const beside = { ...fake(answers), kind: "synapse" as const };
    await new IntegrationsPort(beside).copies();
    expect(beside.asked).toEqual([]);
  });

  it("unlocks a locked part as one change, and swaps a changed copy for a clean one", async () => {
    const engine = fake({ integrations_unlock: { proposal: { id: "u" } }, apply: {}, integrations_copies: {}, integrations_list: { integrations: [kit] } });
    const port = new IntegrationsPort(engine);
    expect((await port.unlock("kit", "skill-sync")).undo).toBe("u");
    expect(engine.asked).toContainEqual(["integrations_unlock", { id: "kit", part: "skill-sync" }]);
    expect((await port.clean("kit", "skill-sync")).integrations).toHaveLength(1);
    expect(engine.asked).toContainEqual(["integrations_copies", { id: "kit", part: "skill-sync" }]);
  });

  it("checks once a day only when there's something to check", async () => {
    const none = fake({ integrations_list: { integrations: [] } });
    await new IntegrationsPort(none).daily();
    expect(none.asked.map(([m]) => m)).toEqual(["integrations_list"]);
    const some = fake({ integrations_list: { integrations: [kit] }, integrations_check: {}, integrations_copies: {} });
    await new IntegrationsPort(some).daily();
    expect(some.asked.map(([m]) => m)).toEqual(["integrations_list", "integrations_check", "integrations_copies"]);
  });
});
