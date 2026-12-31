import { z } from "zod";
import type { EngineLine } from "./codex";

const Tool = z.object({ toolCallId: z.string(), toolName: z.string(), arguments: z.record(z.string(), z.unknown()).nullish() });
const Done = z.object({
  toolCallId: z.string(),
  success: z.boolean(),
  result: z.object({ content: z.string().optional() }).nullish(),
  error: z.object({ message: z.string().optional() }).nullish(),
  shellExecution: z.object({ exitCode: z.number().nullish() }).nullish(),
  fileEdits: z.array(z.object({ path: z.string(), kind: z.string() })).nullish(),
});
const Usage = z.object({ model: z.string(), inputTokens: z.number().optional(), outputTokens: z.number().optional() });
const Event = z.object({ type: z.string(), data: z.record(z.string(), z.unknown()) });
/** Warpcore's own tools (tasks/work-tools.ts), as Copilot names them. */
const OURS = "warpcore-";
/** What Copilot adds under a command's output, for its model. */
const ENDING = /\n?<shellId: [^\n]*>(\n<this failure [^\n]*>)?\s*$/;

/**
 * What GitHub's Copilot CLI says while it works (its session events, 1.0.129), as the lines Codex's adapter reads. The
 * two work the same way: commands start and end, files change, and a last message closes the turn. One for each run,
 * since a command's end doesn't repeat what the command was.
 */
export function copilotReader(): (raw: string) => EngineLine | null {
  const commands = new Map<string, string>();
  const ours = new Map<string, { tool: string; arguments: Record<string, unknown> }>();
  return (raw) => {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return null;
    }
    const event = Event.safeParse(json);
    if (!event.success) return null;
    const { type, data } = event.data;
    if (type === "tool.execution_start") {
      const it = Tool.safeParse(data);
      if (!it.success) return null;
      if (it.data.toolName.startsWith(OURS)) {
        const about = { tool: it.data.toolName.slice(OURS.length), arguments: it.data.arguments ?? {} };
        ours.set(it.data.toolCallId, about);
        return { type: "item.started", item: { id: it.data.toolCallId, type: "mcp_tool_call", ...about } };
      }
      if (it.data.toolName !== "bash") return null;
      const command = String(it.data.arguments?.command ?? "");
      commands.set(it.data.toolCallId, command);
      return { type: "item.started", item: { id: it.data.toolCallId, type: "command_execution", command } };
    }
    if (type === "tool.execution_complete") {
      const it = Done.safeParse(data);
      if (!it.success) return null;
      const { toolCallId: id, success, result, error, shellExecution, fileEdits } = it.data;
      const about = ours.get(id);
      if (about) {
        ours.delete(id);
        return { type: "item.completed", item: { id, type: "mcp_tool_call", ...about, status: success ? "completed" : "failed" } };
      }
      const command = commands.get(id);
      if (command !== undefined) {
        commands.delete(id);
        const text = (result?.content ?? error?.message ?? "").replace(ENDING, "");
        return { type: "item.completed", item: { id, type: "command_execution", command, aggregated_output: text, exit_code: shellExecution?.exitCode ?? null, status: success ? "completed" : "failed" } };
      }
      return fileEdits?.length ? { type: "item.completed", item: { id, type: "file_change", status: success ? "completed" : "failed", changes: fileEdits } } : null;
    }
    if (type === "assistant.message") return typeof data.content === "string" && data.content ? { type: "item.completed", item: { id: "message", type: "agent_message", text: data.content } } : null;
    if (type === "assistant.usage") {
      const it = Usage.safeParse(data);
      return it.success ? { type: "used", used: [{ model: it.data.model, inputTokens: it.data.inputTokens ?? 0, outputTokens: it.data.outputTokens ?? 0, costUsd: null }] } : null;
    }
    if (type === "session.error") return { type: "turn.failed", error: { message: typeof data.message === "string" ? data.message : "Copilot stopped." } };
    return type === "session.idle" ? { type: "turn.completed" } : null;
  };
}
