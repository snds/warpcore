import { describe, expect, it } from "vitest";
import type { AliasInfo } from "@warpcore/contracts";
import type { Gateway, StreamOptions } from "../gateway";
import { createClaude } from "./claude";

function gateway(aliases: Partial<AliasInfo>[] = []) {
  const asked: { alias: string; options?: StreamOptions }[] = [];
  const it: Gateway = {
    aliases: () => aliases as AliasInfo[],
    spend: async () => null,
    async stream(alias, _messages, _signal, options) {
      asked.push({ alias, options });
      return { model: "m", routing: "primary", chunks: (async function* () { yield { text: "no" }; yield { text: "ne" }; })() };
    },
  };
  return { it, asked };
}
const signal = new AbortController().signal;
const computer = (ids: string[], choice: object | null = null) => ({ asked: () => ids.map((id) => ({ id })), can: () => true, budgets: { choose: async () => choice as never }, owner: "local" });

describe("Claude for the helper's check", () => {
  it("asks only Claude on a computer, whoever else is connected", async () => {
    const { it: g, asked } = gateway();
    const claude = createClaude(g, computer(["chatgpt", "anthropic"]));
    expect(claude.can()).toBe(true);
    expect(await claude.ask([], signal)).toBe("none");
    expect(asked).toEqual([{ alias: "general", options: { thinking: false, agents: ["anthropic"] } }]);
    expect(createClaude(g, computer(["chatgpt"])).can()).toBe(false);
  });

  it("keeps to the person's budgets", async () => {
    const { it: g, asked } = gateway();
    await expect(createClaude(g, computer(["claude-code"], { paused: {} })).ask([], signal)).rejects.toThrow("budget_exceeded");
    await expect(createClaude(g, computer(["claude-code"], { agents: ["chatgpt"] })).ask([], signal)).rejects.toThrow("budget_exceeded");
    expect(asked).toEqual([]);
  });

  it("uses a server's model only when it's Claude's own, fallback too", async () => {
    const { it: g, asked } = gateway([{ alias: "general", model: "ollama_chat/q", fallback: "anthropic/h" }, { alias: "strongest", model: "anthropic/o", fallback: "anthropic/o" }]);
    await createClaude(g, null).ask([], signal);
    expect(asked).toEqual([{ alias: "strongest", options: { thinking: false } }]);
    expect(createClaude(gateway([{ alias: "general", model: "ollama_chat/q", fallback: "anthropic/h" }]).it, null).can()).toBe(false);
    expect(createClaude(null, null).can()).toBe(false);
  });
});
