import { z } from "zod";

/**
 * Claude Code's stream-json, as far as the adapter needs it. All of it comes from a program working on
 * untrusted content, so a line is parsed here or dropped, and anything unrecognized is dropped too: a
 * new kind of line from a new version shouldn't stop a task.
 */
/** What one model did in a run. The cost is what a key would have paid. */
export type ModelUse = { model: string; inputTokens: number; outputTokens: number; costUsd: number | null };

export type ClaudeLine =
  | { kind: "turn"; messageId: string | null; text: string; tools: { id: string; name: string; input: Record<string, unknown> }[] }
  | { kind: "tool_result"; toolUseId: string; text: string; isError: boolean }
  | { kind: "result"; isError: boolean; text: string; costUsd: number | null; used: ModelUse[] };

const Block = z
  .object({
    type: z.string(),
    text: z.string().optional(),
    id: z.string().optional(),
    name: z.string().optional(),
    input: z.record(z.string(), z.unknown()).optional(),
    tool_use_id: z.string().optional(),
    is_error: z.boolean().optional(),
    content: z.unknown().optional(),
  })
  .passthrough();

const Line = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("assistant"),
      parent_tool_use_id: z.string().nullable().optional(),
      message: z.object({ id: z.string().optional(), content: z.array(Block) }).passthrough(),
    })
    .passthrough(),
  z
    .object({
      type: z.literal("user"),
      parent_tool_use_id: z.string().nullable().optional(),
      message: z.object({ content: z.union([z.string(), z.array(Block)]) }).passthrough(),
    })
    .passthrough(),
  z
    .object({
      type: z.literal("result"),
      is_error: z.boolean().optional(),
      subtype: z.string().optional(),
      result: z.string().optional(),
      total_cost_usd: z.number().optional(),
      modelUsage: z
        .record(z.string(), z.object({ inputTokens: z.number(), outputTokens: z.number(), cacheReadInputTokens: z.number().default(0), cacheCreationInputTokens: z.number().default(0), costUSD: z.number().optional() }))
        .optional()
        .catch(undefined),
    })
    .passthrough(),
]);

const Limit = z.object({ type: z.literal("rate_limit_event"), rate_limit_info: z.object({ status: z.string(), isUsingOverage: z.boolean().optional(), overageInUse: z.boolean().optional() }) });

/** Whether a line says that the plan is used up and the person is now paying for what goes past it. Claude Code goes on by itself. */
export function paysPastPlan(raw: string): boolean {
  if (!raw.includes('"rate_limit_event"')) return false;
  try {
    const line = Limit.safeParse(JSON.parse(raw));
    if (!line.success) return false;
    const { status, isUsingOverage, overageInUse } = line.data.rate_limit_info;
    return status !== "rejected" && (isUsingOverage === true || overageInUse === true);
  } catch {
    return false;
  }
}

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part) => (part && typeof part === "object" && "text" in part && typeof part.text === "string" ? part.text : "")).join("");
}

/** One line can hold several tool results, so this gives back a list. */
export function parseClaudeLine(raw: string): ClaudeLine[] {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return [];
  }
  const parsed = Line.safeParse(json);
  if (!parsed.success) return [];
  const line = parsed.data;

  if (line.type === "result") {
    const failedSubtype = line.subtype !== undefined && line.subtype !== "success";
    const used = Object.entries(line.modelUsage ?? {}).map(([model, it]) => ({ model, inputTokens: it.inputTokens + it.cacheReadInputTokens + it.cacheCreationInputTokens, outputTokens: it.outputTokens, costUsd: it.costUSD ?? null }));
    return [{ kind: "result", isError: line.is_error === true || failedSubtype, text: line.result ?? line.subtype ?? "", costUsd: line.total_cost_usd ?? null, used }];
  }
  // A subagent's own steps belong to the tool call that started it.
  if (line.parent_tool_use_id) return [];

  if (line.type === "assistant") {
    const tools = line.message.content.flatMap((block) =>
      block.type === "tool_use" && block.id && block.name ? [{ id: block.id, name: block.name, input: block.input ?? {} }] : [],
    );
    const text = line.message.content.map((block) => (block.type === "text" ? (block.text ?? "") : "")).join("");
    return [{ kind: "turn", messageId: line.message.id ?? null, text, tools }];
  }
  if (typeof line.message.content === "string") return [];
  return line.message.content.flatMap((block) =>
    block.type === "tool_result" && block.tool_use_id ? [{ kind: "tool_result" as const, toolUseId: block.tool_use_id, text: resultText(block.content), isError: block.is_error === true }] : [],
  );
}

/** A step with one of Warpcore's own tools (tasks/work-tools.ts), under whatever name an agent's program gives it. */
export function ourStep(name: string, input: Record<string, unknown>): string | null {
  const said = typeof input.name === "string" ? input.name.replace(/[_\s]+/g, " ").trim() : "";
  if (name.endsWith("find_tools")) return "Look in connected apps";
  if (name.endsWith("find_skills")) return "Look for a skill";
  if (name.endsWith("read_skill")) return `Read the skill ${said}`.trim();
  // Grok Build has a tool of the same name, which only passes on the one it names.
  return name.endsWith("use_tool") && said ? `Use ${said}` : null;
}

/** A short name for a step, from what it's about to do. */
export function stepTitle(turn: Extract<ClaudeLine, { kind: "turn" }>): string {
  const tool = turn.tools[0];
  if (tool) {
    const field = (name: string) => (typeof tool.input[name] === "string" ? (tool.input[name] as string) : "");
    if (tool.name === "Bash") return `Run ${field("description") || field("command")}`.trim();
    if (["Edit", "Write", "MultiEdit", "NotebookEdit", "Read"].includes(tool.name)) return `${tool.name} ${field("file_path") || field("notebook_path")}`.trim();
    return ourStep(tool.name, tool.input) ?? tool.name;
  }
  return turn.text.trim().split("\n", 1)[0] || "Thinking";
}
