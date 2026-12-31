import { randomBytes, randomUUID } from "node:crypto";
import { GatewayError, type ChatMessage, type GatewayChunk, type GatewayStream, type ModelToolCall, type ToolDefinition } from "../gateway";

/**
 * Every agent gets the same tools in a chat, whoever makes it. Most models are handed them and call them. An agent on
 * the person's own plan (Claude Code, Codex, Copilot, Grok) is run with nothing it can call, and some models can't take
 * tools at all. Those are told of the same tools in words, and write a call down at the end of their answer. What they
 * write never reaches the screen: it becomes a call like any other model's, under the same rules.
 *
 * Each request has a key of its own, which a call has to carry. A page or a note that holds something shaped like a call
 * can't know it, so an agent that repeats those words asks for nothing.
 */

const OPEN = "<warpcore-call";
const CALL = /<warpcore-call key="(\w+)" name="([\w-]+)">([\s\S]*?)<\/warpcore-call>/g;

/** For an agent that brings tools of its own, all of them turned off here. */
export const NO_TOOLS_OF_ITS_OWN = "You have no tools of your own here: you can't run code, open files or search. Answer in text.";

const written = (key: string, name: string, args: string) => `<warpcore-call key="${key}" name="${name}">${args}</warpcore-call>`;

export function rulesFor(tools: ToolDefinition[], key: string): string {
  return [
    "You can ask Warpcore to do the things below. To do one, end your answer with a line in exactly this shape, the JSON on one line, and nothing after it:",
    written(key, "tool_name", '{"argument": "value"}'),
    "Write one line for each thing to do. The person never sees these lines. Warpcore then tells you what came of it, and you carry on.",
    ...tools.map((it) => `${it.name}: ${it.description}\nIts JSON: ${JSON.stringify(it.parameters)}`),
  ].join("\n\n");
}

/** The conversation for an agent with no tools of its own: earlier calls and their results as words. */
export function asWords(messages: ChatMessage[], tools: ToolDefinition[], key: string): ChatMessage[] {
  return [
    ...(tools.length ? [{ role: "system" as const, content: rulesFor(tools, key) }] : []),
    ...messages.map((it): ChatMessage => {
      if (it.role === "tool") return { role: "user", content: `Warpcore did what you asked. What came of it:\n${it.content}\n\nCarry on with your answer from where it stopped, without repeating it.` };
      if (it.role === "assistant" && it.toolCalls?.length) return { role: "assistant", content: [it.content, ...it.toolCalls.map((call) => written(key, call.name, call.arguments))].join("\n") };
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
export async function* readWritten(chunks: AsyncIterable<GatewayChunk>, key: string): AsyncGenerator<GatewayChunk> {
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
  const toolCalls = [...held.matchAll(CALL)].filter(([, its]) => its === key).map(([, , name, args]): ModelToolCall => ({ id: randomUUID(), name: name!, arguments: args!.trim() }));
  // Cut short, it asked for nothing that can be done. Its answer above still stands.
  if (toolCalls.length) yield { toolCalls };
}

export async function withWrittenTools(messages: ChatMessage[], tools: ToolDefinition[] | undefined, ask: (messages: ChatMessage[]) => Promise<GatewayStream>): Promise<GatewayStream> {
  // Once its turns to call are used up it's offered none, and what came of the earlier ones still has to be words.
  if (!tools?.length && !messages.some((it) => it.role === "tool")) return ask(messages);
  const key = randomBytes(4).toString("hex");
  const opened = await ask(asWords(messages, tools ?? [], key));
  return { ...opened, chunks: readWritten(opened.chunks, key) };
}

/** What a server says of a request it can't take as it is, such as one with tools for a model that has none. */
const CANT_TAKE = new Set([400, 404, 422]);

/** Hands a model its tools, and tells it of them in words when it can't take them. `ask` throws with the status it was refused with. */
export async function withAnyTools(messages: ChatMessage[], tools: ToolDefinition[] | undefined, ask: (messages: ChatMessage[], tools?: ToolDefinition[]) => Promise<GatewayStream>): Promise<GatewayStream> {
  try {
    return await ask(messages, tools);
  } catch (err) {
    if (!(tools?.length || messages.some((it) => it.role === "tool")) || !(err instanceof GatewayError) || err.code !== "gateway_error" || !CANT_TAKE.has(err.status ?? 0)) throw err;
    return withWrittenTools(messages, tools, (words) => ask(words));
  }
}
