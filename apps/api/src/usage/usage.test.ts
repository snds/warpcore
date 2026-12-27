import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Usage } from "@warpcore/contracts";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it, vi } from "vitest";
import type { Db } from "../db/client";
import type { Gateway, GatewayChunk } from "../gateway";
import { countedGateway, createUsageCounts, type Used } from "./counts";
import type { Reading } from "./limits";
import { createUsage, type Agent } from "./service";

const MINUTE = 60_000;
const known = (leftPercent: number): Reading => ({ left: "known", limits: [{ id: "week", period: "week", hours: null, model: null, leftPercent, dollars: null, resetsAt: null, level: "ok" }], extra: null, credits: null });
const agent = (id: string, over: Partial<Agent> = {}): Agent => ({ id, name: id, kind: "plan", cost: "estimate", usageUrl: null, connected: true, read: null, ...over });

async function setup(agents: Agent[]) {
  const client = drizzle(new PGlite());
  await migrate(client, { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
  // A Wednesday, by this computer's clock.
  let clock = new Date(2026, 11, 23, 12).getTime();
  const counts = createUsageCounts(client as unknown as Db, () => clock);
  const usage = createUsage({ counts, agents: async () => agents, now: () => clock, firstMs: 50 });
  const read = async () => Usage.parse(await usage.read());
  return { counts, usage, read, to: (day: number, hour: number) => (clock = new Date(2026, 11, day, hour).getTime()), pass: (ms: number) => (clock += ms) };
}

describe("what agents have used, and what's left", { timeout: 30_000 }, () => {
  it("adds up today and the week since Monday, by agent and model", async () => {
    const { counts, read, to } = await setup([agent("claude-code"), agent("chatgpt"), agent("idle", { connected: false })]);
    const used = (provider: string, model: string, inputTokens: number, costUsd: number | null): Used => ({ provider, model, inputTokens, outputTokens: 1, costUsd });
    to(20, 23); // Sunday: last week.
    await counts.add(used("claude-code", "opus", 1000, 1));
    to(21, 0);
    await counts.add(used("claude-code", "opus", 100, 0.5));
    to(23, 9);
    await counts.add(used("claude-code", "sonnet", 10, 0.25));
    await counts.add(used("claude-code", "sonnet", 10, 0.25));
    await counts.add(used("chatgpt", "gpt", 5, null));
    await counts.add(used("c-gone", "own/model", 3, null));
    const { agents } = await read();
    expect(agents.map((it) => [it.id, it.left])).toEqual([["claude-code", "unavailable"], ["chatgpt", "unavailable"], ["c-gone", "signed-out"]]);
    expect(agents[0]!.used).toEqual({ today: { inputTokens: 20, outputTokens: 2, costUsd: 0.5 }, week: { inputTokens: 120, outputTokens: 3, costUsd: 1 }, monthUsd: 2 });
    expect(agents[0]!.models.map((it) => [it.model, it.today.inputTokens, it.week.inputTokens])).toEqual([["opus", 0, 100], ["sonnet", 20, 20]]);
    expect(agents[1]!.used.week.costUsd).toBeNull();
  });

  it("asks what's left at most every 2 minutes, sooner after a reply, and keeps the last number when it can't", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const ask = vi.fn(async () => known(80));
    const { usage, read, pass } = await setup([agent("claude-code", { read: ask })]);
    const first = (await read()).agents[0]!;
    expect(first).toMatchObject({ left: "known", limits: [{ leftPercent: 80 }] });
    await read();
    expect(ask).toHaveBeenCalledTimes(1);

    ask.mockResolvedValue(known(70));
    pass(MINUTE);
    usage.add({ provider: "claude-code", model: "opus", inputTokens: 1, outputTokens: 1, costUsd: null });
    await read();
    expect(ask).toHaveBeenCalledTimes(2);
    await vi.waitFor(async () => expect((await read()).agents[0]!.limits[0]!.leftPercent).toBe(70));

    ask.mockRejectedValue(new Error("offline"));
    pass(3 * MINUTE);
    await read();
    await vi.waitFor(async () => expect((await read()).agents[0]).toMatchObject({ left: "stale", limits: [{ leftPercent: 70 }] }));
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("says it's waiting when the first look is slow or fails, and never holds the page up", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { read } = await setup([agent("claude-code", { read: () => new Promise(() => undefined) }), agent("chatgpt", { read: async () => Promise.reject(new Error("no")) }), agent("ollama", { kind: "local" }), agent("openrouter", { kind: "key", read: async () => ({ left: "none" }) })]);
    expect((await read()).agents.map((it) => it.left)).toEqual(["waiting", "waiting", "none", "none"]);
  });

  it("forgets what's left once the agent is signed out", async () => {
    const mine = agent("claude-code", { read: async () => known(80) });
    const { counts, read } = await setup([mine]);
    await counts.add({ provider: "claude-code", model: "opus", inputTokens: 1, outputTokens: 1, costUsd: null });
    expect((await read()).agents[0]!.left).toBe("known");
    mine.connected = false;
    expect((await read()).agents[0]).toMatchObject({ left: "signed-out", limits: [], checkedAt: null });
  });
});

describe("countedGateway", () => {
  const run = async (opened: { model: string; provider?: string }, chunks: GatewayChunk[]) => {
    const add = vi.fn();
    const gateway = { stream: async () => ({ ...opened, routing: "primary", chunks: (async function* () { yield* chunks; })() }) } as unknown as Gateway;
    const seen = [];
    for await (const chunk of (await countedGateway(gateway, add).stream("general", [], new AbortController().signal)).chunks) seen.push(chunk);
    expect(seen).toEqual(chunks);
    return add.mock.calls.map(([it]) => it as Used);
  };
  const usage = { inputTokens: 3, outputTokens: 2, costUsd: null };

  it("counts each call once, by provider and model, with a real price before an estimate", async () => {
    expect(await run({ model: "claude-code/opus" }, [{ text: "Hi" }, { usage: { ...usage, estimatedUsd: 0.1 } }])).toEqual([{ provider: "claude-code", model: "opus", inputTokens: 3, outputTokens: 2, costUsd: 0.1 }]);
    expect(await run({ model: "openrouter/qwen/q3" }, [{ usage: { ...usage, costUsd: 0.2, estimatedUsd: 0.1 } }])).toMatchObject([{ provider: "openrouter", model: "qwen/q3", costUsd: 0.2 }]);
    expect(await run({ model: "own/name", provider: "c-1" }, [{ usage }])).toMatchObject([{ provider: "c-1", model: "own/name", costUsd: null }]);
  });
  it("leaves out the helper, and a call that says nothing about tokens", async () => {
    expect(await run({ model: "Built-in helper" }, [{ usage }])).toEqual([]);
    expect(await run({ model: "ollama/q" }, [{ text: "Hi" }])).toEqual([]);
  });
});
