import { randomUUID } from "node:crypto";
import type { ChatMessage, GatewayChunk, GatewayStream, ModelToolCall, ToolDefinition } from "../../gateway";

/**
 * An agent on the person's own plan (Claude Code, Codex, Copilot, Grok) is run with nothing it can call. The few tools
 * a project's chat can't do without are described to it in words, and it writes a call down at the end of its answer.
 * What it writes never reaches the screen: it becomes a call like any other model's.
 */

const OPEN = "<warpcore-call";
const CALL = /<warpcore-call name="([a-z_]+)">([\s\S]*?)<\/warpcore-call>/g;

const written = (name: string, args: string) => `<warpcore-call name="${name}">${args}</warpcore-call>`;

export function rulesFor(tools: ToolDefinition[]): string {
  return [
    "You can ask Warpcore to do the things below. To do one, end your answer with a line in exactly this shape, the JSON on one line, and nothing after it:",
    written("tool_name", '{"argument": "value"}'),
    "Write one line for each thing to do. The person never sees these lines. Warpcore then tells you what came of it, and you carry on.",
    ...tools.map((it) => `${it.name}: ${it.description}\nIts JSON: ${JSON.stringify(it.parameters)}`),
  ].join("\n\n");
}

/** The conversation for an agent with no tools of its own: earlier calls and their results as words. */
export function asWords(messages: ChatMessage[], tools: ToolDefinition[]): ChatMessage[] {
  return [
    { role: "system", content: rulesFor(tools) },
    ...messages.map((it): ChatMessage => {
      if (it.role === "tool") return { role: "user", content: `Warpcore did what you asked. What came of it:\n${it.content}\n\nCarry on with your answer from where it stopped, without repeating it.` };
      if (it.role === "assistant" && it.toolCalls?.length) return { role: "assistant", content: [it.content, ...it.toolCalls.map((call) => written(call.name, call.arguments))].join("\n") };
      return it;
    }),
  ];
}

/** How much of the end of `text` could be the start of a call. */
function maybeOpening(text: string): number {
  for (let size = Math.min(OPEN.length - 1, text.length); size > 0; size--) if (OPEN.startsWith(text.slice(-size))) return size;
  return 0;
}

/** The answer's words as they come, and the calls written at its end as calls. */
export async function* readWritten(chunks: AsyncIterable<GatewayChunk>): AsyncGenerator<GatewayChunk> {
  let held = "";
  for await (const chunk of chunks) {
    if (!("text" in chunk)) {
      yield chunk;
      continue;
    }
    held += chunk.text;
    const at = held.indexOf(OPEN);
    const free = at >= 0 ? at : held.length - maybeOpening(held);
    if (free > 0) yield { text: held.slice(0, free) };
    held = held.slice(free);
  }
  if (!held.startsWith(OPEN)) {
    if (held) yield { text: held };
    return;
  }
  const toolCalls = [...held.matchAll(CALL)].map(([, name, args]): ModelToolCall => ({ id: randomUUID(), name: name!, arguments: args!.trim() }));
  // Cut short, it asked for nothing that can be done. Its answer above still stands.
  if (toolCalls.length) yield { toolCalls };
}

export async function withWrittenTools(messages: ChatMessage[], tools: ToolDefinition[] | undefined, ask: (messages: ChatMessage[]) => Promise<GatewayStream>): Promise<GatewayStream> {
  if (!tools?.length) return ask(messages);
  const opened = await ask(asWords(messages, tools));
  return { ...opened, chunks: readWritten(opened.chunks) };
}
