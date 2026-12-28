import { describe, expect, it } from "vitest";
import type { ChatMessage, GatewayChunk } from "../../gateway";
import { asWords, readWritten, withWrittenTools } from "./written-tools";

const tool = { name: "start_thread", description: "Start a thread.", parameters: { type: "object" } };
async function* from(...texts: string[]): AsyncGenerator<GatewayChunk> {
  for (const text of texts) yield { text };
  yield { usage: { inputTokens: 1, outputTokens: 1, costUsd: null } };
}
async function read(...texts: string[]) {
  const out: GatewayChunk[] = [];
  for await (const chunk of readWritten(from(...texts))) out.push(chunk);
  return { said: out.flatMap((it) => ("text" in it ? [it.text] : [])).join(""), calls: out.flatMap((it) => ("toolCalls" in it ? it.toolCalls : [])), used: out.some((it) => "usage" in it) };
}

describe("calls written by an agent on its own plan", () => {
  it("become calls, and never show, even split across pieces", async () => {
    const { said, calls, used } = await read("Two jobs.\n<warp", 'core-call name="start_thread">{"title":"A"}</warpcore', '-call>\n<warpcore-call name="start_thread">{"title":"B"}</warpcore-call>');
    expect(said).toBe("Two jobs.\n");
    expect(calls.map((it) => [it.name, it.arguments])).toEqual([["start_thread", '{"title":"A"}'], ["start_thread", '{"title":"B"}']]);
    expect(new Set(calls.map((it) => it.id)).size).toBe(2);
    expect(used).toBe(true);
  });

  it("leaves other words alone, angle brackets included", async () => {
    expect((await read("Use <", "b> here, then <warp", "drive>.")).said).toBe("Use <b> here, then <warpdrive>.");
    expect((await read("Ends with <warp")).said).toBe("Ends with <warp");
  });

  it("does nothing with a call that was cut short", async () => {
    const { said, calls } = await read('Yes. <warpcore-call name="start_thread">{"tit');
    expect(said).toBe("Yes. ");
    expect(calls).toEqual([]);
  });

  it("tells the agent what it can ask for, and what came of it, in words", () => {
    const words = asWords([{ role: "user", content: "Go" }, { role: "assistant", content: "On it.", toolCalls: [{ id: "1", name: "start_thread", arguments: "{}" }] }, { role: "tool", toolCallId: "1", content: '{"started":true}' }], [tool]);
    expect(words[0]).toMatchObject({ role: "system", content: expect.stringContaining("start_thread: Start a thread.") });
    expect(words.slice(1).map((it) => it.role)).toEqual(["user", "assistant", "user"]);
    expect(words[2]!.content).toContain('<warpcore-call name="start_thread">{}</warpcore-call>');
    expect(words[3]!.content).toContain('{"started":true}');
  });

  it("changes nothing when there's nothing it may call", async () => {
    const given: ChatMessage[] = [{ role: "user", content: "Hi" }];
    let got: ChatMessage[] = [];
    await withWrittenTools(given, undefined, async (messages) => ((got = messages), { model: "m", routing: "primary", chunks: from("x") }));
    expect(got).toBe(given);
  });
});
