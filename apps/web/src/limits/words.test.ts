import { describe, expect, it } from "vitest";
import type { AgentUsage } from "@warpcore/contracts";
import type { Budget } from "@warpcore/contracts/budgets";
import { inOrder } from "./store";
import { agentRows, lowWords } from "./sidebar-left";
import { leftOf, pausedWords, stopWords, tokens, usedWords } from "./words";

const NOW = new Date(2026, 11, 23, 10, 0).getTime();
const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0).toISOString();
const none = { inputTokens: 0, outputTokens: 0, costUsd: null };
const agent = (over: Partial<AgentUsage> = {}): AgentUsage => ({ id: "claude-code", name: "Claude Code", kind: "plan", cost: "estimate", left: "known", limits: [], checkedAt: null, extra: null, credits: null, usageUrl: null, used: { today: none, week: none, monthUsd: null }, models: [], ...over });
const limit = (leftPercent: number, over: Partial<AgentUsage["limits"][number]> = {}): AgentUsage["limits"][number] => ({ id: "w", period: "week", hours: null, model: null, leftPercent, dollars: null, resetsAt: at(28, 9), level: leftPercent <= 5 ? "out" : leftPercent <= 20 ? "low" : "ok", ...over });
const budget = (over: Partial<Budget> = {}): Budget => ({ id: "b1", name: "x", agentId: "claude-code", keepPercent: null, pastPlan: false, capUsd: null, capEvery: "week", keepCredits: null, uses: [], projectIds: [], asksFirst: false, ...over });

describe("what's left", () => {
  it("stays in the agent's own unit, and says where the person's limit stops", () => {
    expect(leftOf(agent({ limits: [limit(61)] }), budget({ keepPercent: 10 }), NOW)).toMatchObject({ value: "61% left, stops at 10%", percent: 61, stopAt: 10, caption: "Resets Monday, 9:00 AM" });
    expect(leftOf(agent({ limits: [limit(76, { dollars: { left: 3.8, total: 5 } })] }), budget(), NOW).value).toBe("$3.80/$5");
    expect(leftOf(agent({ limits: [limit(0)] }), budget({ keepPercent: 10 }), NOW).value).toBe("Used up");
  });
  it("says about only for a price nobody charged", () => {
    const used = { today: none, week: { ...none, costUsd: 1.2 }, monthUsd: 3 };
    expect(leftOf(agent({ used }), budget({ capUsd: 5 })).value).toBe("About $3.80/$5");
    expect(leftOf(agent({ used, cost: "charged" as AgentUsage["cost"] }), budget({ capUsd: 5 })).value).toBe("$3.80/$5");
  });
  it("has no bar when it isn't known", () => {
    expect(leftOf(agent({ left: "unavailable" }), budget())).toEqual({ value: "Unavailable", quiet: true });
    expect(leftOf(agent({ left: "none", kind: "local" }), budget())).toEqual({ value: "Free" });
    expect(leftOf(agent({ left: "signed-out" }), budget())).toEqual({ value: "You're signed out" });
  });
  it("counts paid use past the plan from what the agent says was spent", () => {
    const past = budget({ pastPlan: true, capUsd: 20, capEvery: "month" });
    expect(leftOf(agent({ extra: { on: true, spentUsd: 2.1, limitUsd: 50 } }), past)).toMatchObject({ value: "$17.90/$20", caption: "This month" });
    expect(leftOf(agent({ extra: { on: false, spentUsd: 0, limitUsd: null } }), past).value).toBe("Turned off in Claude Code");
    expect(leftOf(agent({ credits: 120 as never }), { ...past, capUsd: null, keepCredits: 50 }).value).toBe("120 credits left, stops at 50");
  });
});

it("shortens tokens, and leaves out a cost of nothing", () => {
  expect([950, 840_000, 4_200_000, 999_900].map(tokens)).toEqual(["950", "840K", "4.2M", "1M"]);
  expect(usedWords({ inputTokens: 90_000, outputTokens: 0, costUsd: null }, "estimate")).toBe("90K tokens");
  expect(usedWords(none, "estimate")).toBe("Nothing yet");
});

it("says why a chat stopped, and until when", () => {
  const it_ = (over: object) => pausedWords({ why: "used-up", until: at(23, 15), budget: budget(), ...over } as never, "Claude Code", NOW);
  expect(it_({})).toBe("Claude Code is used up until 3:00 PM");
  expect(it_({ why: "kept", until: null, budget: budget({ keepPercent: 10 }) })).toBe("Claude Code reached your limit of 10% left");
  expect(it_({ why: "signed-out", until: null })).toBe("You're signed out of Claude Code");
  expect(stopWords(budget({ capUsd: 20, capEvery: "month" }))).toBe("$20 a month");
});

describe("the sidebar's foot", () => {
  const two = (first: number, second: number, keepPercent: number | null = null) =>
    agentRows({
      usage: { agents: [agent({ limits: [limit(first, { resetsAt: null })] }), agent({ id: "chatgpt", name: "ChatGPT", limits: [limit(second)] })] } as never,
      budgets: { budgets: [budget({ id: "b2", agentId: "chatgpt" }), budget({ keepPercent }), budget({ id: "b3", uses: ["automations"], keepPercent: 50 })], order: { general: ["b1", "b2"] } },
    });
  it("lists each agent once, in the order chats use them", () => expect(two(61, 80).map((it) => it.name)).toEqual(["Claude Code", "ChatGPT"]));
  it("says nothing while there's plenty", () => expect(lowWords(two(61, 80))).toBeNull());
  it("says when the one in use is low, used up, or at the person's own limit", () => {
    expect(lowWords(two(12, 80))?.text).toBe("Claude Code: 12% left");
    expect(lowWords(two(0, 80))?.text).toBe("Using ChatGPT");
    expect(lowWords(two(30, 80, 30))?.text).toBe("Using ChatGPT");
    expect(lowWords(two(0, 0))?.text).toBe("Your plans are used up");
  });
});

it("puts what isn't in the order last, and leaves out limits for one kind of work", () => {
  const budgets = [budget({ id: "new" }), budget({ id: "past", pastPlan: true, capUsd: 5 }), budget({ id: "auto", uses: ["automations"] }), budget({ id: "first" })];
  expect(inOrder({ budgets, order: { general: ["first", "past"] } }, "general").map((it) => it.id)).toEqual(["first", "past", "new"]);
});
