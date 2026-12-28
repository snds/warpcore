import type { Message } from "@warpcore/contracts";

/**
 * Whether Continue may run a step again (from the agent-protocol research: say what an interruption left behind).
 * The reply that broke off asked for a tool, and no result for that call came back before it stopped, so the
 * model can't tell whether it ran and may ask for it again. Matters most for a step that posts, pushes or deploys.
 */
export function mayRepeat(messages: readonly Pick<Message, "role" | "status" | "toolCalls" | "toolCallId">[]): boolean {
  const cut = [...messages].reverse().find((m) => m.role === "assistant");
  if (!cut || cut.status === "complete" || !cut.toolCalls?.length) return false;
  const answered = new Set(messages.filter((m) => m.role === "tool" && m.toolCallId).map((m) => m.toolCallId));
  // The question about an integration is the app's own, not a step.
  return cut.toolCalls.some((call) => call.name !== "integration_near_miss" && !answered.has(call.id));
}

export const MAY_REPEAT_WORDS = "The last step may run again.";
