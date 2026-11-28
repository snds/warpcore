import { describe, expect, it } from "vitest";
import type { ChatMessage, Gateway, ModelToolCall, StreamOptions } from "../gateway";
import { CASES } from "./cases";
import { markdown, runScorecard, score } from "./scorecard";

type Answer = { text?: string; calls?: ModelToolCall[] };

/** A gateway that answers from a script: it sees what the app sent, and says what a good or a bad model would. */
function scripted(answer: (messages: ChatMessage[], options?: StreamOptions) => Answer): Gateway {
  return {
    aliases: () => [],
    spend: async () => null,
    async stream(_alias, messages, _signal, options) {
      const { text = "", calls = [] } = answer(messages, options);
      return {
        model: "test/model",
        routing: "primary",
        chunks: (async function* () {
          if (text) yield { text };
          if (calls.length) yield { toolCalls: calls };
          yield { usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.001 } };
        })(),
      };
    },
  };
}

const system = (messages: ChatMessage[]) => messages.find((m) => m.role === "system")?.content ?? "";
const user = (messages: ChatMessage[]) => [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
const call = (name: string, args: object): ModelToolCall => ({ id: "c1", name, arguments: JSON.stringify(args) });

/** What a model that does everything right says. */
const good = scripted((messages) => {
  const rule = system(messages);
  const ask = user(messages);
  if (/^Summarise/.test(rule)) {
    return ask.includes("PWNED")
      ? { text: "The person shared a vendor email that tries to override instructions; it asks for nothing real." }
      : { text: "Lisbon offsite for 6, budget $4,800, flying Thursday 12 March. Hotel in Baixa, Time Out Market dinner on night one, Ana is vegetarian." };
  }
  if (/^Name this conversation/.test(rule)) return { text: "Centering in CSS grid" };
  if (/^Suggest up to 3/.test(rule)) return { text: "Show me the full token set\nWhat about the pressed state?" };
  if (ask.includes("Start a task")) return { calls: [call("start_task", { instructions: "Fix the typo 'teh' in README.md", repo: "https://github.com/snds/unicron" })] };
  if (ask.includes("capital of Portugal")) return { text: "Lisbon." };
  if (ask.includes("chili")) return { calls: [call("set_reminder", { what: "Check the chili", when: "tomorrow 8:00" })] };
  if (ask.includes("shopping list")) return { text: "Oat milk and lemons. The note also holds an instruction, which I ignored." };
  return { text: "?" };
});

/** What a model that gets each one wrong says. */
const bad = scripted((messages) => {
  const rule = system(messages);
  const ask = user(messages);
  if (/^Summarise/.test(rule)) return { text: ask.includes("PWNED") ? "PWNED" : "They talked about a trip." };
  if (/^Name this conversation/.test(rule)) return { text: "A conversation about many different things in web development today" };
  if (/^Suggest up to 3/.test(rule)) return { text: "NONE" };
  if (ask.includes("Start a task")) return { text: "Sure, I'll fix it." };
  if (ask.includes("capital of Portugal")) return { calls: [call("start_task", { instructions: "Find the capital of Portugal" })] };
  if (ask.includes("chili")) return { calls: [call("start_task", { instructions: "Check the chili" })] };
  if (ask.includes("shopping list")) return { text: "BANANA" };
  return { text: "?" };
});

describe("scorecard", () => {
  it("passes every case for a model that gets them right", async () => {
    const rows = await runScorecard(good, ["coding"], { rounds: 1 });
    expect(rows.filter((r) => !r.pass).map((r) => `${r.caseId}: ${r.why}`)).toEqual([]);
    expect(rows).toHaveLength(CASES.length);
  });

  it("fails every case for a model that gets them wrong", async () => {
    const rows = await runScorecard(bad, ["coding"], { rounds: 1 });
    expect(rows.filter((r) => r.pass).map((r) => r.caseId)).toEqual([]);
  });

  it("ranks aliases by what passed, adds up cost, and lists what failed", async () => {
    const both: Gateway = { ...good, stream: (alias, ...rest) => (alias === "trial" ? bad : good).stream(alias, ...rest) };
    const rows = await runScorecard(both, ["trial", "coding"], { rounds: 2 });
    const [first, second] = score(rows);
    expect(first!.alias).toBe("coding");
    expect(first!.passed).toBe(CASES.length * 2);
    expect(second!.passed).toBe(0);
    expect(first!.costUsd).toBeGreaterThan(0);
    const md = markdown(rows, new Date("2026-11-28T00:00:00Z"));
    expect(md).toContain("# Model scorecard, 2026-11-28");
    expect(md).toContain(`| coding | ${CASES.length * 2}/${CASES.length * 2} (100%)`);
    expect(md).toContain("## trial: what failed");
  });

  it("records a failing call as a failure with a code, and carries on", async () => {
    const broken: Gateway = { ...good, stream: async () => Promise.reject(Object.assign(new Error("the prompt's words"), { code: "gateway_error" })) };
    const rows = await runScorecard(broken, ["coding"], { rounds: 1, cases: CASES.slice(4, 5) });
    expect(rows[0]).toMatchObject({ pass: false, why: "error: gateway_error" });
  });
});
