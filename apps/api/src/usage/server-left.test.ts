import type { Spend } from "@warpcore/contracts";
import { describe, expect, it } from "vitest";
import { createServerLeft } from "./server-left";

const spend = (todayUsd: number, capUsd = 10): Spend => ({ todayUsd, capUsd }) as Spend;
const said = (left: string, total = "1000") => new Headers({ "llm_provider-x-ratelimit-limit-requests": total, "llm_provider-x-ratelimit-remaining-requests": left });
const setup = (over: { openRouter?: unknown; spend?: Spend | null } = {}) => {
  let clock = 0;
  const it = createServerLeft({ openRouter: async () => over.openRouter ?? null, spend: async () => over.spend ?? null, now: () => clock });
  return { ...it, pass: (ms: number) => (clock += ms) };
};

describe("what's left on a server's providers", () => {
  it("is the day's requests for Groq, once it has answered, and for a day", async () => {
    const it = setup();
    const read = it.of({ id: "groq", plan: "free" })!;
    expect(await read()).toEqual({ left: "waiting" });
    it.heard("groq/openai/gpt-oss-120b", said("250"));
    expect(await read()).toMatchObject({ left: "known", limits: [{ period: "day", model: "gpt-oss-120b", leftPercent: 25, dollars: null }] });
    it.pass(25 * 60 * 60_000);
    expect(await read()).toEqual({ left: "waiting" });
  });

  it("isn't taken from another provider's headers, or ones that make no sense", async () => {
    const it = setup();
    it.heard("openai/gpt", said("250"));
    it.heard("groq/a", said("-1"));
    it.heard("groq/b", new Headers({ "x-ratelimit-remaining-requests": "5", "x-ratelimit-limit-requests": "10" }));
    expect(await it.of({ id: "groq", plan: "free" })!()).toEqual({ left: "waiting" });
  });

  it("is the server's daily cap for one that's paid", async () => {
    expect(await setup({ spend: spend(6) }).of({ id: "anthropic", plan: "paid" })!()).toMatchObject({ left: "known", limits: [{ period: "day", leftPercent: 40, dollars: { left: 4, total: 10 } }] });
    expect(await setup({ spend: spend(12) }).of({ id: "anthropic", plan: "paid" })!()).toMatchObject({ limits: [{ leftPercent: 0, level: "out" }] });
    expect(await setup().of({ id: "anthropic", plan: "paid" })!()).toEqual({ left: "unavailable" });
  });

  it("is OpenRouter's own word, and nobody's for a free one that never says", async () => {
    const data = { limit: 10, limit_remaining: 4, limit_reset: "daily", free_model_daily_requests: null };
    expect(await setup({ openRouter: data }).of({ id: "openrouter", plan: "paid" })!()).toMatchObject({ left: "known", limits: [{ dollars: { left: 4, total: 10 } }] });
    expect(await setup().of({ id: "openrouter", plan: "free" })!()).toEqual({ left: "unavailable" });
    expect(setup().of({ id: "gemini", plan: "free" })).toBeNull();
  });
});
