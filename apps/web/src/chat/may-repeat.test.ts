import { describe, expect, it } from "vitest";
import { mayRepeat } from "./may-repeat";

const user = { role: "user" as const, status: "complete" as const, toolCalls: null, toolCallId: null };
const cut = (calls: string[]) => ({ role: "assistant" as const, status: "interrupted" as const, toolCalls: calls.map((id) => ({ id, name: "create_issue", arguments: "{}" })), toolCallId: null });
const result = (id: string) => ({ role: "tool" as const, status: "complete" as const, toolCalls: null, toolCallId: id });

describe("mayRepeat", () => {
  it("warns when the cut-off reply asked for a step that never answered", () => {
    expect(mayRepeat([user, cut(["a"])])).toBe(true);
    expect(mayRepeat([user, cut(["a", "b"]), result("a")])).toBe(true);
  });
  it("stays quiet when every step it asked for answered, or it asked for none", () => {
    expect(mayRepeat([user, cut(["a"]), result("a")])).toBe(false);
    expect(mayRepeat([user, cut([])])).toBe(false);
    expect(mayRepeat([user, { ...cut(["a"]), status: "complete" as const }])).toBe(false);
    expect(mayRepeat([user])).toBe(false);
  });
});
