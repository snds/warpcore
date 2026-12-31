import type { ReplyEvent } from "@warpcore/contracts";

/**
 * A reply's events in AG-UI's shape (landscape pick 5): the open event stream between an agent and an app, which
 * also carries A2UI interface payloads. Warpcore's own app keeps reading its own events; this view is for anything
 * that speaks AG-UI, and the first step towards A2UI surfaces built from Unicron parts.
 *
 * Every Warpcore event has a place: text and tool calls map to AG-UI's own events, and the rest (routing, named
 * waits, queue, cost) go as CUSTOM events named `warpcore.<type>`, so nothing is lost and nothing is invented.
 * https://docs.ag-ui.com/concepts/events
 */
export type AgUiEvent =
  | { type: "RUN_STARTED"; threadId: string; runId: string }
  | { type: "RUN_FINISHED"; threadId: string; runId: string; result?: unknown }
  | { type: "RUN_ERROR"; message: string; code?: string }
  | { type: "TEXT_MESSAGE_START"; messageId: string; role: "assistant" }
  | { type: "TEXT_MESSAGE_CONTENT"; messageId: string; delta: string }
  | { type: "TEXT_MESSAGE_END"; messageId: string }
  | { type: "TOOL_CALL_START"; toolCallId: string; toolCallName: string; parentMessageId?: string }
  | { type: "TOOL_CALL_ARGS"; toolCallId: string; delta: string }
  | { type: "TOOL_CALL_END"; toolCallId: string }
  | { type: "TOOL_CALL_RESULT"; messageId: string; toolCallId: string; content: string; role: "tool" }
  | { type: "CUSTOM"; name: string; value: unknown };

/**
 * Turns one reply's events into AG-UI events, in order. It keeps a little state (whether the run and the current
 * text message have started), so a stream that resumes partway feeds it the earlier events first and drops what
 * they produce.
 */
export function agUiTranslator(threadId: string, runId: string) {
  let started = false;
  /** The text message open now: a new one starts after each round of tool calls. */
  let open: string | null = null;
  let round = 0;
  /** A call that comes again only says how far it is, which AG-UI has no event for. */
  const called = new Set<string>();

  const closeText = (out: AgUiEvent[]) => {
    if (open) out.push({ type: "TEXT_MESSAGE_END", messageId: open });
    open = null;
  };

  return function translate(event: ReplyEvent): AgUiEvent[] {
    const out: AgUiEvent[] = [];
    if (!started) {
      started = true;
      out.push({ type: "RUN_STARTED", threadId, runId });
    }
    switch (event.type) {
      case "token":
        if (!event.text) break;
        if (!open) {
          open = round === 0 ? runId : `${runId}:${round}`;
          out.push({ type: "TEXT_MESSAGE_START", messageId: open, role: "assistant" });
        }
        out.push({ type: "TEXT_MESSAGE_CONTENT", messageId: open, delta: event.text });
        break;
      case "tool_call": {
        if (called.has(event.call.id)) break;
        called.add(event.call.id);
        const parent = open ?? undefined;
        closeText(out);
        out.push({ type: "TOOL_CALL_START", toolCallId: event.call.id, toolCallName: event.call.name, ...(parent ? { parentMessageId: parent } : {}) });
        out.push({ type: "TOOL_CALL_ARGS", toolCallId: event.call.id, delta: event.call.arguments });
        out.push({ type: "TOOL_CALL_END", toolCallId: event.call.id });
        round++;
        break;
      }
      case "tool_result":
        out.push({ type: "TOOL_CALL_RESULT", messageId: `${runId}:tool:${event.toolCallId}`, toolCallId: event.toolCallId, content: event.content, role: "tool" });
        break;
      case "done":
        closeText(out);
        out.push({ type: "RUN_FINISHED", threadId, runId, result: { messageId: event.message?.id ?? null } });
        break;
      case "error":
        closeText(out);
        out.push({ type: "RUN_ERROR", message: event.message, code: event.code });
        break;
      default:
        // routing, phase, queue, cost: Warpcore's own, carried whole.
        out.push({ type: "CUSTOM", name: `warpcore.${event.type}`, value: event });
    }
    return out;
  };
}
