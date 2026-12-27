import { describe, expect, it } from "vitest";
import { fromChatGpt, fromClaude, fromCopilot, fromOpenRouter } from "./limits";

const at = "2026-12-27T05:00:00.000Z";
const seconds = Date.parse(at) / 1000;

describe("what's left on a Claude plan", () => {
  const plan = (rate_limits: object | null, rate_limits_available = true) => ({ session: {}, subscription_type: "max", rate_limits_available, rate_limits });
  it("puts the limit that runs out first, first", () => {
    const read = fromClaude(plan({ five_hour: { utilization: 38, utilization_precise: 38.4, resets_at: at }, seven_day: { utilization: 81, resets_at: at }, seven_day_opus: null, extra_usage: { is_enabled: true, monthly_limit: 5000, currency: "USD", used_credits: 1200, utilization: 24 } }));
    expect(read).toEqual({
      left: "known",
      limits: [
        { id: "seven_day", period: "week", hours: null, model: null, leftPercent: 19, dollars: null, resetsAt: at, level: "low" },
        { id: "five_hour", period: "hours", hours: 5, model: null, leftPercent: 61.6, dollars: null, resetsAt: at, level: "ok" },
      ],
      extra: { on: true, spentUsd: 12, limitUsd: 50 },
      credits: null,
    });
  });
  it("is used up at 100, whatever the finer number says, and names a model's own limit once", () => {
    const read = fromClaude(plan({ seven_day_opus: { utilization: 100, utilization_precise: 99.7, resets_at: null }, model_scoped: [{ display_name: "Opus", utilization: 100, resets_at: null }, { display_name: "Fable", utilization: 10, resets_at: null }] }));
    expect(read.left === "known" && read.limits.map((it) => [it.model, it.leftPercent, it.level])).toEqual([["Opus", 0, "out"], ["Fable", 90, "ok"]]);
  });
  it("leaves out what was spent past the plan in another currency, and a limit nobody set", () => {
    const extra = (it: object) => {
      const read = fromClaude(plan({ seven_day: { utilization: 1 }, extra_usage: { is_enabled: true, ...it } }));
      return read.left === "known" && read.extra;
    };
    expect(extra({ used_credits: 1200, monthly_limit: 5000, currency: "EUR" })).toEqual({ on: true, spentUsd: null, limitUsd: null });
    expect(extra({ used_credits: 0, monthly_limit: null })).toEqual({ on: true, spentUsd: 0, limitUsd: null });
  });
  it("takes Claude Code's own warning", () => {
    const read = fromClaude(plan({ five_hour: { utilization: 60, resets_at: at } }), new Set(["five_hour"]));
    expect(read.left === "known" && read.limits[0]!.level).toBe("low");
  });
  it("has none when a key pays, and fails when the plan's couldn't be read or the answer changed", () => {
    expect(fromClaude(plan(null, false))).toEqual({ left: "unavailable" });
    expect(() => fromClaude(plan(null))).toThrow();
    expect(() => fromClaude(plan({}))).toThrow();
    expect(() => fromClaude({ something: "else" })).toThrow();
  });
});

describe("what's left on a ChatGPT plan", () => {
  it("reads the plan's two limits, a model's own, and credits", () => {
    const rateLimits = { limitId: "codex", limitName: null, primary: { usedPercent: 96, windowDurationMins: 300, resetsAt: seconds }, secondary: { usedPercent: 20, windowDurationMins: 10080, resetsAt: seconds }, credits: { hasCredits: true, unlimited: false, balance: "120" } };
    const read = fromChatGpt({ rateLimits, rateLimitsByLimitId: { codex: rateLimits, spark: { limitId: "spark", limitName: "Spark", primary: { usedPercent: 50, windowDurationMins: 1440, resetsAt: null }, secondary: null } } });
    expect(read.left === "known" && read.limits.map((it) => [it.period, it.hours, it.model, it.leftPercent, it.level, it.resetsAt])).toEqual([
      ["hours", 5, null, 4, "out", at],
      ["day", null, "Spark", 50, "ok", null],
      ["week", null, null, 80, "ok", at],
    ]);
    expect(read).toMatchObject({ credits: "120" });
  });
  it("is unavailable when it names no limit", () => {
    expect(fromChatGpt({ rateLimits: { primary: null, secondary: null } })).toEqual({ left: "unavailable" });
  });
});

describe("what's left on an OpenRouter key", () => {
  const sunday = new Date("2026-12-27T03:00:00Z");
  it("is the key's limit in dollars, until it starts again", () => {
    const read = (limit_reset: string | null) => fromOpenRouter({ data: { limit: 5, limit_remaining: 0.8, limit_reset } }, false, sunday);
    expect(read("weekly")).toMatchObject({ left: "known", limits: [{ period: "week", dollars: { left: 0.8, total: 5 }, leftPercent: 16, level: "low", resetsAt: "2026-12-28T00:00:00.000Z" }] });
    expect(read("monthly")).toMatchObject({ limits: [{ period: "month", resetsAt: "2027-01-01T00:00:00.000Z" }] });
    expect(read(null)).toMatchObject({ limits: [{ period: null, resetsAt: null }] });
  });
  it("on the free plan, is the day's free requests", () => {
    const answer = { data: { limit: null, limit_remaining: null, limit_reset: null, free_model_daily_requests: { limit: 50, remaining: 40, used: 10 } } };
    expect(fromOpenRouter(answer, true, sunday)).toMatchObject({ limits: [{ id: "free", period: "day", dollars: null, leftPercent: 80 }] });
    expect(fromOpenRouter(answer, false, sunday)).toEqual({ left: "none" });
  });
});

describe("what's left on a Copilot plan", () => {
  const quota = (over: object = {}) => ({ isUnlimitedEntitlement: false, entitlementRequests: 300, usedRequests: 285, usageAllowedWithExhaustedQuota: true, remainingPercentage: 5, overage: 0, overageAllowedWithExhaustedQuota: true, resetDate: at, ...over });
  it("reads the month's limit, says when going past it costs money, and leaves out what an editor uses", () => {
    expect(fromCopilot({ quotaSnapshots: { premium_interactions: quota({ overage: 150 }), chat: quota({ isUnlimitedEntitlement: true, entitlementRequests: -1, remainingPercentage: 100 }), completions: quota({ remainingPercentage: 0 }) } })).toEqual({
      left: "known",
      limits: [{ id: "premium", period: "month", hours: null, model: null, leftPercent: 5, dollars: null, resetsAt: at, level: expect.any(String) }],
      extra: { on: true, spentUsd: 1.5, limitUsd: null },
      credits: null,
    });
  });
  it("has none when everything is unlimited, and says so when GitHub doesn't tell", () => {
    expect(fromCopilot({ quotaSnapshots: { chat: quota({ isUnlimitedEntitlement: true }) } })).toEqual({ left: "none" });
    expect(fromCopilot({ quotaSnapshots: {} })).toEqual({ left: "unavailable" });
    expect(() => fromCopilot({ something: "else" })).toThrow();
  });
});
