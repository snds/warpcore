import { describe, expect, it } from "vitest";
import type { ReplyEvent } from "@warpcore/contracts";
import { agUiTranslator } from "./ag-ui";

const run = (events: ReplyEvent[]) => {
  const translate = agUiTranslator("s1", "r1");
  return events.flatMap((e) => translate(e));
};

describe("AG-UI view of a reply", () => {
  it("brackets the run and the text, and carries Warpcore's own events as CUSTOM", () => {
    const out = run([
      { type: "phase", phase: "starting" },
      { type: "routing", alias: "general", model: "ollama_chat/qwen3.6:35b", routing: "primary" },
      { type: "token", text: "Hi " },
      { type: "token", text: "there" },
      { type: "done", message: null },
    ]);
    expect(out.map((e) => e.type)).toEqual(["RUN_STARTED", "CUSTOM", "CUSTOM", "TEXT_MESSAGE_START", "TEXT_MESSAGE_CONTENT", "TEXT_MESSAGE_CONTENT", "TEXT_MESSAGE_END", "RUN_FINISHED"]);
    expect(out[0]).toEqual({ type: "RUN_STARTED", threadId: "s1", runId: "r1" });
    expect(out[1]).toMatchObject({ name: "warpcore.phase" });
    expect(out[5]).toEqual({ type: "TEXT_MESSAGE_CONTENT", messageId: "r1", delta: "there" });
  });

  it("closes the text before a tool call, and starts a new text message after it", () => {
    const out = run([
      { type: "token", text: "Starting it." },
      { type: "tool_call", call: { id: "c1", name: "start_task", arguments: "{\"instructions\":\"x\"}" } },
      { type: "tool_result", toolCallId: "c1", content: "{\"started\":true}" },
      { type: "token", text: "Started." },
      { type: "error", code: "gateway_error", message: "The model stopped responding.", partial: null },
    ]);
    expect(out.map((e) => e.type)).toEqual([
      "RUN_STARTED",
      "TEXT_MESSAGE_START",
      "TEXT_MESSAGE_CONTENT",
      "TEXT_MESSAGE_END",
      "TOOL_CALL_START",
      "TOOL_CALL_ARGS",
      "TOOL_CALL_END",
      "TOOL_CALL_RESULT",
      "TEXT_MESSAGE_START",
      "TEXT_MESSAGE_CONTENT",
      "TEXT_MESSAGE_END",
      "RUN_ERROR",
    ]);
    expect(out[4]).toEqual({ type: "TOOL_CALL_START", toolCallId: "c1", toolCallName: "start_task", parentMessageId: "r1" });
    expect(out[8]).toMatchObject({ messageId: "r1:1" });
    expect(out.at(-1)).toEqual({ type: "RUN_ERROR", message: "The model stopped responding.", code: "gateway_error" });
  });
});
