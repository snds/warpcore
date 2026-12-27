import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { AgentUsage, ReplyEvent, Usage } from "@warpcore/contracts";
import { Budget } from "@warpcore/contracts/budgets";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import type { Db } from "../db/client";
import type { Gateway } from "../gateway";
import { createSessionStore } from "../sessions/store";
import { choose, complete, createBudgets, ownId, stopOf, type Work } from "./service";

const weekFrom = "2026-12-21T08:00:00.000Z";
const monday = "2026-12-28T08:00:00.000Z";
const none = { inputTokens: 0, outputTokens: 0, costUsd: null };
const agent = (id: string, leftPercent: number | null, over: Partial<AgentUsage> = {}): AgentUsage => ({
  id, name: id, kind: "plan", cost: "estimate", left: leftPercent === null ? "unavailable" : "known", checkedAt: null, extra: null, credits: null, usageUrl: null, models: [], used: { today: none, week: none, monthUsd: null },
  limits: leftPercent === null ? [] : [{ id: "w", period: "week", hours: null, model: null, leftPercent, dollars: null, resetsAt: monday, level: "ok" }],
  ...over,
});
const spent = (costUsd: number, monthUsd: number | null = costUsd) => ({ used: { today: none, week: { ...none, costUsd }, monthUsd } });
const budget = (agentId: string, over: Partial<Budget> = {}): Budget => ({ id: randomUUID(), name: agentId, agentId, keepPercent: null, pastPlan: false, capUsd: null, capEvery: "week", keepCredits: null, uses: [], projectIds: [], asksFirst: false, ...over });
const usage = (...agents: AgentUsage[]): Usage => ({ todayFrom: weekFrom, weekFrom, agents });
const work = (over: Partial<Work> = {}): Work => ({ alias: "general", use: "chats", projectId: null, picked: null, ...over });
const can = () => true;

describe("when a budget stops", () => {
  it("keeps its share, and says when there's room again", () => {
    expect(stopOf(budget("claude-code", { keepPercent: 10 }), agent("claude-code", 11), weekFrom)).toBeNull();
    expect(stopOf(budget("claude-code", { keepPercent: 10 }), agent("claude-code", 10), weekFrom)).toEqual({ why: "kept", until: monday });
    expect(stopOf(budget("claude-code"), agent("claude-code", 0), weekFrom)).toEqual({ why: "used-up", until: monday });
  });
  it("says so when going on would be paid", () => {
    expect(stopOf(budget("claude-code"), agent("claude-code", 0, { extra: { on: true, spentUsd: null, limitUsd: null } }), weekFrom)?.why).toBe("would-cost");
  });
  it("waits for the last of the limits it reached, and ignores one model's own", () => {
    const [week] = agent("claude-code", 0).limits;
    const hours = { ...week!, id: "h", period: "hours" as const, hours: 5, resetsAt: "2026-12-26T23:00:00.000Z" };
    expect(stopOf(budget("claude-code"), agent("claude-code", 0, { limits: [hours, week!] }), weekFrom)?.until).toBe(monday);
    expect(stopOf(budget("claude-code"), agent("claude-code", 0, { limits: [{ ...week!, model: "Opus" }] }), weekFrom)).toBeNull();
  });
  it("stops at its dollars, and when its agent is gone, but not for a number nobody shares", () => {
    expect(stopOf(budget("anthropic", { capUsd: 5 }), agent("anthropic", null, spent(4.99)), weekFrom)).toBeNull();
    expect(stopOf(budget("anthropic", { capUsd: 5 }), agent("anthropic", null, spent(5)), weekFrom)).toMatchObject({ why: "cap" });
    expect(stopOf(budget("anthropic", { capUsd: 5, capEvery: "month" }), agent("anthropic", null, spent(1, 5)), weekFrom)).toMatchObject({ why: "cap" });
    expect(stopOf(budget("anthropic", { capUsd: 5, capEvery: "month" }), agent("anthropic", null, spent(4, 4)), weekFrom)).toBeNull();
    expect(stopOf(budget("anthropic"), undefined, weekFrom)).toEqual({ why: "signed-out", until: null });
  });
});

describe("a budget for paid use past a plan", () => {
  const plan = budget("claude-code");
  const past = budget("claude-code", { pastPlan: true, capUsd: 20 });
  const other = budget("chatgpt");
  const all = { budgets: [plan, past, other], order: { general: [plan.id, other.id, past.id] } };
  const out = (spentUsd: number | null, on = true) => agent("claude-code", 0, { extra: { on, spentUsd, limitUsd: null } });

  it("waits until every plan is used up, then may go on past its own", () => {
    expect(choose(all, usage(agent("claude-code", 40), agent("chatgpt", 40)), work(), can)).toEqual({ budget: plan, agents: ["claude-code", "chatgpt"], pastPlan: [] });
    expect(choose(all, usage(out(3), agent("chatgpt", 40)), work(), can)).toMatchObject({ budget: other });
    expect(choose(all, usage(out(3), agent("chatgpt", 0)), work(), can)).toEqual({ budget: past, agents: ["claude-code"], pastPlan: ["claude-code"] });
  });
  it("never takes the share of the plan that's kept", () => {
    const keeps = { ...plan, keepPercent: 10 };
    expect(choose({ budgets: [keeps, past], order: {} }, usage(agent("claude-code", 8)), work(), can)).toMatchObject({ paused: { budget: keeps, why: "kept", goOn: [] } });
  });
  it("stops at its dollars, when it's switched off at the agent, and when nobody says what was spent", () => {
    expect(stopOf(past, out(19.99), weekFrom)).toBeNull();
    expect(stopOf(past, out(20), weekFrom)).toMatchObject({ why: "cap", until: expect.any(String) });
    expect(stopOf(past, out(null), weekFrom)).toEqual({ why: "cap", until: null });
    expect(stopOf(past, out(3, false), weekFrom)).toEqual({ why: "paid-off", until: null });
  });
  it("stops at the credits it keeps", () => {
    const credits = budget("chatgpt", { pastPlan: true, keepCredits: 100 });
    const has = (credits: string | null) => agent("chatgpt", 0, { extra: { on: true, spentUsd: null, limitUsd: null }, credits });
    expect(stopOf(credits, has("101"), weekFrom)).toBeNull();
    for (const left of ["100", null, "a few"]) expect(stopOf(credits, has(left), weekFrom), String(left)).toMatchObject({ why: "cap" });
  });
  it("needs a limit", () => {
    expect(Budget.safeParse({ ...past, capUsd: null }).success).toBe(false);
    // One saved before there was any of this.
    const { pastPlan: _p, capEvery: _e, keepCredits: _k, ...older } = plan;
    expect(Budget.parse(older)).toEqual(plan);
  });
});

describe("which budget does the work", () => {
  const everyday = budget("claude-code", { keepPercent: 10, uses: ["chats"] });
  const overnight = budget("chatgpt", { uses: ["automations"] });
  const paid = budget("anthropic", { capUsd: 5, asksFirst: true });
  const all = { budgets: [paid, overnight, everyday], order: { general: [everyday.id, overnight.id, paid.id] } };

  it("is the first in the job's order that covers it", () => {
    const now = usage(agent("claude-code", 60), agent("chatgpt", 60), agent("anthropic", null));
    expect(choose(all, now, work(), can)).toEqual({ budget: everyday, agents: ["claude-code"], pastPlan: [] });
    expect(choose(all, now, work({ use: "automations" }), can)).toMatchObject({ budget: overnight });
    expect(choose(all, now, work({ picked: overnight.id }), can)).toMatchObject({ budget: overnight, agents: ["chatgpt", "claude-code"] });
  });
  it("covers a project's work, whatever it is", () => {
    const projectId = randomUUID();
    const own = budget("chatgpt", { projectIds: [projectId] });
    const now = usage(agent("chatgpt", 60));
    expect(choose({ budgets: [own], order: {} }, now, work({ projectId, use: "helpers" }), can)).toMatchObject({ budget: own });
    expect(choose({ budgets: [own], order: {} }, now, work(), can)).toBeNull();
  });
  it("goes on to another plan by itself, and never to one that asks first", () => {
    const spare = budget("chatgpt");
    const out = usage(agent("claude-code", 10), agent("chatgpt", 60), agent("anthropic", null));
    expect(choose({ ...all, budgets: [...all.budgets, spare] }, out, work(), can)).toMatchObject({ budget: spare, agents: ["chatgpt"] });
    expect(choose(all, out, work(), can)).toEqual({ paused: { budget: everyday, why: "kept", until: monday, goOn: [paid] } });
    expect(choose(all, out, work({ picked: paid.id }), can)).toMatchObject({ budget: paid, agents: ["anthropic"] });
  });
  it("leaves out one whose agent can't work in a repo, for work in one", () => {
    const now = usage(agent("claude-code", 60), agent("anthropic", null));
    const inRepos = (id: string, _alias: string, repo: boolean) => !repo || id !== "claude-code";
    expect(choose(all, now, work({ repo: true }), inRepos)).toMatchObject({ budget: paid });
    expect(choose(all, now, work(), inRepos)).toMatchObject({ budget: everyday });
  });
  it("offers nothing when nothing has room, and skips an agent that can't do the job", () => {
    expect(choose(all, usage(agent("claude-code", 0), agent("anthropic", null, spent(6))), work(), can)).toMatchObject({ paused: { why: "used-up", goOn: [] } });
    expect(choose(all, usage(agent("claude-code", 60), agent("anthropic", null)), work(), (id) => id === "anthropic")).toMatchObject({ budget: paid });
  });
});

describe("several limits on one agent", () => {
  const project = randomUUID();
  const own = budget("claude-code", { keepPercent: 10 });
  const nights = budget("claude-code", { keepPercent: 50, uses: ["automations"] });
  const here = budget("claude-code", { keepPercent: 30, projectIds: [project] });
  const gpt = budget("chatgpt");
  const all = { budgets: [own, nights, here, gpt], order: { general: [gpt.id, own.id] } };
  const at = (left: number, over: Partial<Work>) => choose({ ...all, order: { general: [own.id, gpt.id] } }, usage(agent("claude-code", left), agent("chatgpt", 40)), work(over), can);

  it("goes by the closest one: the project's, then the kind of work's, then the agent's own", () => {
    expect(at(40, { use: "chats" })).toMatchObject({ budget: own });
    expect(at(40, { use: "automations" })).toMatchObject({ budget: gpt });
    expect(at(40, { use: "automations", projectId: project })).toMatchObject({ budget: here });
    expect(at(20, { use: "chats", projectId: project })).toMatchObject({ budget: gpt });
  });
  it("stands where its agent does in the order", () => {
    expect(choose(all, usage(agent("claude-code", 90), agent("chatgpt", 40)), work({ use: "automations" }), can)).toMatchObject({ budget: gpt, agents: ["chatgpt", "claude-code"] });
  });
  it("isn't got around by picking the agent", () => {
    expect(at(90, { picked: own.id, projectId: project })).toMatchObject({ budget: here });
    expect(choose(all, usage(agent("claude-code", 20), agent("chatgpt", null, { left: "signed-out" })), work({ picked: own.id, projectId: project }), can)).toMatchObject({ paused: { budget: here, why: "kept" } });
  });
});

describe("an agent nobody set a limit for", () => {
  const agents = [{ id: "claude-code", name: "Claude Code" }, { id: "chatgpt", name: "ChatGPT" }, { id: "anthropic", name: "Claude" }];
  const own = budget("chatgpt");
  const past = budget("chatgpt", { pastPlan: true, capUsd: 5 });

  it("has one all the same, before paid use past a plan", () => {
    const full = complete({ budgets: [own, past], order: { general: [own.id, past.id] } }, agents, () => ["claude-code", "chatgpt", "anthropic"], ["general", "coding"]);
    expect(full.order.general).toEqual([own.id, ownId("claude-code"), ownId("anthropic"), past.id]);
    expect(full.order.coding).toEqual([ownId("claude-code"), own.id, ownId("anthropic"), past.id]);
    expect(complete(full, agents, () => [], ["general", "coding"])).toEqual(full);
    expect(Budget.safeParse(full.budgets.at(-1)).success).toBe(true);
  });
  it("still has its own when its only limit is for automations", () => {
    expect(complete({ budgets: [budget("claude-code", { uses: ["automations"] })], order: {} }, agents, () => [], []).budgets.map((it) => it.agentId)).toEqual(["claude-code", "claude-code", "chatgpt", "anthropic"]);
  });
});

describe("budgets in a chat", { timeout: 30_000 }, () => {
  const client = drizzle(new PGlite());
  const db = client as unknown as Db;
  const store = createSessionStore(db);
  let left = 60;
  const reorder = vi.fn(async () => undefined);
  const connected = [{ id: "claude-code", name: "Claude Code" }, { id: "anthropic", name: "Claude" }];
  const stream = vi.fn<Gateway["stream"]>(async () => ({ model: "claude-code/opus", routing: "primary", chunks: (async function* () { yield { text: "Hello" }; })() }));
  const gateway: Gateway = { aliases: () => [{ alias: "general", description: "", model: "claude-code/opus", fallback: "anthropic/haiku" }], spend: async () => null, stream };
  const budgets = createBudgets({ db, usage: async () => usage(agent("claude-code", left), agent("anthropic", null)), can, agents: () => connected, order: () => connected.map((it) => it.id), aliases: ["general"], reorder });
  const args = [{ verify: async (sub: string) => ({ email: `${sub}@example.com`, sub }) }, store, gateway] as unknown as Parameters<typeof createApp>;
  const app = (() => {
    const all = [...args] as unknown[];
    // Every part in between is left out.
    all[31] = budgets;
    return createApp(...(all as Parameters<typeof createApp>));
  })();
  const call = async (method: string, path: string, body?: unknown, who = "sean") => {
    const res = await app.request(`/api${path}`, { method, headers: { [ACCESS_HEADER]: who, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: res.status, body: (await res.json().catch(() => null)) as Record<string, any> };
  };
  const events = async (chat: string, reply: string): Promise<ReplyEvent[]> => {
    const res = await app.request(`/api/sessions/${chat}/replies/${reply}/events`, { headers: { [ACCESS_HEADER]: "sean" } });
    return (await res.text()).split("\n").flatMap((line) => (line.startsWith("data:") && line.length > 6 ? [JSON.parse(line.slice(5)) as ReplyEvent] : []));
  };
  beforeAll(() => migrate(client, { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") }));

  const everyday = budget("claude-code", { keepPercent: 10 });
  const paid = budget("anthropic", { asksFirst: true });

  it("keeps each person's own, and drops an order's unknown budgets", async () => {
    const saved = await call("PUT", "/budgets", { budgets: [everyday, paid], order: { general: [everyday.id, randomUUID(), paid.id] } });
    expect(saved).toMatchObject({ status: 200, body: { order: { general: [everyday.id, paid.id] } } });
    expect((await call("GET", "/budgets")).body).toEqual(saved.body);
    // Someone who set nothing gets one for each agent.
    const bobs = (await call("GET", "/budgets", undefined, "bob")).body;
    expect(bobs).toMatchObject({ budgets: [{ id: ownId("claude-code"), asksFirst: false }, { id: ownId("anthropic"), name: "Claude", asksFirst: false }], order: { general: [ownId("claude-code"), ownId("anthropic")] } });
    expect((await call("PUT", "/budgets", bobs, "bob")).body).toEqual(bobs);
    expect(reorder).not.toHaveBeenCalled();
    await call("PUT", "/budgets", { ...bobs, order: { general: [...bobs.order.general].reverse() } }, "bob");
    expect(reorder).toHaveBeenCalledWith("general", ["anthropic", "claude-code"]);
    expect((await call("PUT", "/budgets", { budgets: [everyday, everyday], order: {} })).status).toBe(400);
  });

  it("asks nobody once it stops, says why, and goes on with what the person picks", async () => {
    const chat = await store.create("sean", { partition: "personal" });
    await store.append("sean", chat.id, { role: "user", content: "Hi" });
    expect((await call("GET", `/sessions/${chat.id}/budget?alias=general`)).body).toMatchObject({ budget: { id: everyday.id }, paused: null });

    left = 8;
    const stopped = (await call("POST", `/sessions/${chat.id}/replies`, { alias: "general" })).body.reply;
    expect((await events(chat.id, stopped.id)).at(-1)).toMatchObject({ type: "error", code: "budget_paused" });
    expect(stream).not.toHaveBeenCalled();
    expect((await call("GET", `/sessions/${chat.id}/budget?alias=general`)).body).toMatchObject({ budget: null, paused: { budget: { id: everyday.id }, why: "kept", until: monday, goOn: [{ id: paid.id }] } });

    const going = (await call("POST", `/sessions/${chat.id}/replies`, { alias: "general", budgetId: paid.id })).body.reply;
    expect((await events(chat.id, going.id)).at(-1)).toMatchObject({ type: "done", message: { content: "Hello" } });
    // The chat's name and next steps come after it, inside the same budget.
    await vi.waitFor(() => expect(stream.mock.calls.length).toBeGreaterThan(1));
    expect(stream.mock.calls.map(([, , , options]) => options?.agents)).toEqual(stream.mock.calls.map(() => ["anthropic"]));
    expect((await call("GET", `/sessions/${chat.id}/budget?alias=general`)).body.budget).toBeNull();
  });

  it("says who a chat that isn't there yet would use, and stops nothing for someone who set no limit", async () => {
    left = 0;
    expect((await call("GET", "/budgets/next?alias=general", undefined, "ana")).body).toMatchObject({ budget: { agentId: "anthropic" }, paused: null });
    expect((await call("GET", "/budgets/next?alias=general")).body).toMatchObject({ budget: null, paused: { why: "used-up" } });
    expect((await call("GET", `/budgets/next?alias=general&budgetId=${paid.id}`)).body).toMatchObject({ budget: { id: paid.id }, paused: null });
    expect((await call("GET", "/budgets/next")).status).toBe(400);
  });

  it("uses the chat's own pick", async () => {
    const chat = await store.create("sean", { partition: "personal" });
    expect((await call("PATCH", `/sessions/${chat.id}`, { budgetId: paid.id })).body.session.budgetId).toBe(paid.id);
    expect((await call("GET", `/sessions/${chat.id}/budget?alias=general`)).body.budget.id).toBe(paid.id);
    expect((await call("GET", `/sessions/${chat.id}/budget?alias=general`, undefined, "bob")).status).toBe(404);
  });
});
