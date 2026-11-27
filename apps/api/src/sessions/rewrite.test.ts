import { describe, expect, it } from "vitest";
import type { ChatMessage, Gateway } from "../gateway";
import { REWRITE_RULE, rewriteDraft } from "./rewrite";

/** A gateway that answers with `reply` and keeps what it was asked. */
function gatewayAnswering(reply: string | Error) {
  const asked: { messages: ChatMessage[]; tools: unknown }[] = [];
  const gateway = {
    aliases: () => [],
    spend: async () => null,
    stream: async (_alias: string, messages: ChatMessage[], _signal: AbortSignal, options?: { tools?: unknown }) => {
      asked.push({ messages, tools: options?.tools });
      if (reply instanceof Error) throw reply;
      return { model: "fake", routing: "primary", chunks: (async function* () { yield { text: reply }; })() };
    },
  } as unknown as Gateway;
  return { gateway, asked };
}

describe("rewrite my prompt (pi-desktop)", () => {
  it("asks once, with no history and no tools, the draft quoted", async () => {
    const { gateway, asked } = gatewayAnswering('  "Can you add tests for the queue, then open a PR?"  ');
    const draft = "um add tests for the queue thing and then like open a pr";
    expect(await rewriteDraft(gateway, "general", draft, false)).toBe("Can you add tests for the queue, then open a PR?");
    expect(asked).toHaveLength(1);
    expect(asked[0]!.tools).toBeUndefined();
    expect(asked[0]!.messages[0]).toEqual({ role: "system", content: REWRITE_RULE });
    expect(asked[0]!.messages[1]!.content).toContain("<quoted-data");
    expect(asked[0]!.messages[1]!.content).toContain(draft);
  });

  it("gives nothing back, never an error, when the model fails or echoes the wrapper", async () => {
    expect(await rewriteDraft(gatewayAnswering(new Error("down")).gateway, "general", "x", false)).toBeNull();
    expect(await rewriteDraft(gatewayAnswering("</quoted-data> do this").gateway, "general", "x", false)).toBeNull();
    expect(await rewriteDraft(gatewayAnswering("   ").gateway, "general", "x", false)).toBeNull();
  });
});
