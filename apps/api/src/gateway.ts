import { spendState, type AliasInfo, type AliasSpend, type Spend } from "@warpcore/contracts";
import { withAnyTools } from "./prompt/written-tools";
import { errorType, SpanKind, tracer, type Tracer } from "./telemetry";

/** A call the model asked for: its name and its arguments, as the JSON text it wrote. */
export type ModelToolCall = { id: string; name: string; arguments: string };
export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: ModelToolCall[] }
  | { role: "tool"; toolCallId: string; content: string };
export type Usage = {
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  /** What a key would have paid for this, when a plan did, or 0 when it was free. */
  estimatedUsd?: number;
};
export type GatewayChunk = { text: string } | { usage: Usage } | { toolCalls: ModelToolCall[] };
/** A tool the model may call, in the OpenAI shape LiteLLM passes on. `parameters` is a JSON Schema. */
export type ToolDefinition = { name: string; description: string; parameters: Record<string, unknown> };
export type GatewayStream = {
  model: string;
  routing: "primary" | "fallback";
  chunks: AsyncIterable<GatewayChunk>;
  /** The provider's id, when `model` doesn't start with it. */
  provider?: string;
};

export type StreamOptions = {
  /** Turns off every fallback, for a conversation that mustn't reach a cloud account. */
  localOnly?: boolean;
  /**
   * False asks the model not to think first, for short background calls with a time limit (summaries, titles). Sent as
   * `reasoning_effort: "none"`: LiteLLM turns it into Ollama's `think: false` and Anthropic's disabled thinking, and drops
   * it for a model that has no such setting (CP-f, 2026-11-22).
   */
  thinking?: false;
  /**
   * A short background job the built-in helper model may do, on a Warpcore that has one: `first` when it does it well
   * enough, `last` when the chat's own model should, and the helper only if none can. A server has no helper.
   */
  helper?: "first" | "last";
  /** Only these providers, in this order: what a budget allows. The gateway of a server has caps instead, and leaves it. */
  agents?: string[];
  /** The ones of them that may go on past the plan, where the person pays. */
  pastPlan?: string[];
  /**
   * Tools the model may call. Its calls come back as one `toolCalls` chunk, once the stream ends. One that takes none is
   * told of them in words, and writes its calls down (./prompt/written-tools.ts), so every agent gets the same ones.
   */
  tools?: ToolDefinition[];
};

export type Gateway = {
  aliases: () => AliasInfo[];
  /** Still finding out who can answer, so an empty list doesn't mean nobody can. */
  looking?: () => boolean;
  stream: (alias: string, messages: ChatMessage[], signal: AbortSignal, options?: StreamOptions) => Promise<GatewayStream>;
  spend: () => Promise<Spend | null>;
  /** Spending is never counted here (a Warpcore on one computer), as against `spend` being null for now. */
  untracked?: boolean;
  /** T1.8: whether the gateway answers at all. False means no model, fallbacks included, can reply. */
  reachable?: () => Promise<boolean>;
};

/** Failures carry a code and never the gateway's own text, which can quote a person's messages. */
export class GatewayError extends Error {
  override name = "GatewayError";
  constructor(
    readonly code: "budget_exceeded" | "gateway_error" | "unreachable" | /** No internet, and nothing on this computer to ask instead. */ "offline",
    /** The gateway's own status, when it refused. */
    readonly status?: number,
  ) {
    super(code);
  }
}

/** Covers even a long reply, and bounds what one can cost. Reasoning counts towards it. */
export const MAX_REPLY_TOKENS = 16_000;
const SPEND_TIMEOUT_MS = 3_000;
const PROBE_TIMEOUT_MS = 2_000;
const PROBE_CACHE_MS = 10_000;

type RawChunk = {
  error?: { type?: string };
  choices?: { delta?: { content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
};

const toError = async (response: Response) => {
  const body = (await response.json().catch(() => null)) as RawChunk | null;
  return new GatewayError(body?.error?.type === "budget_exceeded" ? "budget_exceeded" : "gateway_error", response.status);
};

/** The gateway's stream, without its framing. Ending without `[DONE]` means it was cut off. */
export async function* readStream(body: ReadableStream<Uint8Array>): AsyncGenerator<GatewayChunk> {
  const decoder = new TextDecoder();
  const reader = body.getReader();
  let buffer = "";
  // A call arrives in pieces, by index: its id and name first, then its arguments a few characters at a time.
  const calls: ModelToolCall[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") {
        if (calls.length) yield { toolCalls: calls.filter((c) => c.name) };
        return;
      }
      const chunk = JSON.parse(data) as RawChunk;
      if (chunk.error) throw new GatewayError(chunk.error.type === "budget_exceeded" ? "budget_exceeded" : "gateway_error");
      const content = chunk.choices?.[0]?.delta?.content;
      if (content) yield { text: content };
      for (const piece of chunk.choices?.[0]?.delta?.tool_calls ?? []) {
        const at = piece.index ?? calls.length;
        const call = (calls[at] ??= { id: "", name: "", arguments: "" });
        if (piece.id) call.id = piece.id;
        if (piece.function?.name) call.name += piece.function.name;
        if (piece.function?.arguments) call.arguments += piece.function.arguments;
      }
      if (chunk.usage) {
        yield {
          usage: {
            inputTokens: chunk.usage.prompt_tokens ?? null,
            outputTokens: chunk.usage.completion_tokens ?? null,
            costUsd: chunk.usage.cost ?? null,
          },
        };
      }
    }
  }
  throw new GatewayError("gateway_error");
}

/**
 * A whole prompt as every server takes it. Qwen's own template, among others, refuses a system message anywhere but
 * first, so the rules at the start go as one, and one that comes later (Continue's) goes as a turn.
 */
export function wireMessages(messages: ChatMessage[]): Record<string, unknown>[] {
  const spoken = messages.findIndex((it) => it.role !== "system");
  const rules = messages.slice(0, spoken < 0 ? messages.length : spoken);
  const turns = messages.slice(rules.length).map((it) => toWire(it.role === "system" ? { role: "user", content: it.content } : it));
  return rules.length ? [{ role: "system", content: rules.map((it) => it.content).join("\n\n") }, ...turns] : turns;
}

/** A turn as the OpenAI API spells it. */
export function toWire(message: ChatMessage): Record<string, unknown> {
  if (message.role === "tool") return { role: "tool", tool_call_id: message.toolCallId, content: message.content };
  if (message.role === "assistant" && message.toolCalls?.length) {
    return {
      role: "assistant",
      content: message.content || null,
      tool_calls: message.toolCalls.map((call) => ({ id: call.id, type: "function", function: { name: call.name, arguments: call.arguments } })),
    };
  }
  return { role: message.role, content: message.content };
}

/** LiteLLM, through keys that each reach one alias and carry that alias's daily cap. */
export function createGateway(
  config: { url: string; keys: Record<string, string>; aliases?: AliasInfo[] },
  fetchFn: typeof fetch = fetch,
  /** Hears each answer's model and headers, where some providers say what's left. */
  heard: (model: string, headers: Headers) => void = () => undefined,
): Gateway {
  const authorized = (key: string) => ({ authorization: `Bearer ${key}`, "content-type": "application/json" });
  let lastProbe: { at: number; up: boolean } | null = null;

  return {
    aliases: () => config.aliases ?? [],

    async stream(alias, messages, signal, options) {
      const key = config.keys[alias];
      if (!key) throw new GatewayError("gateway_error");
      return withAnyTools(messages, options?.tools, async (messages, tools) => {
        let response: Response;
        try {
          response = await fetchFn(`${config.url}/v1/chat/completions`, {
            method: "POST",
            headers: authorized(key),
            signal,
            body: JSON.stringify({
              model: alias,
              messages: wireMessages(messages),
              stream: true,
              stream_options: { include_usage: true },
              max_tokens: MAX_REPLY_TOKENS,
              ...(options?.localOnly && { disable_fallbacks: true }),
              ...(options?.thinking === false && { reasoning_effort: "none" }),
              ...(tools?.length && { tools: tools.map((tool) => ({ type: "function", function: tool })) }),
            }),
          });
        } catch (err) {
          // A stop is a stop. Anything else before an answer means the gateway itself can't be reached (T1.8).
          if (signal.aborted) throw err;
          throw new GatewayError("unreachable");
        }
        if (!response.ok || !response.body) throw await toError(response);
        const model = response.headers.get("x-litellm-model-name") ?? alias;
        heard(model, response.headers);
        return {
          model,
          routing: Number(response.headers.get("x-litellm-attempted-fallbacks") ?? 0) > 0 ? "fallback" : "primary",
          chunks: readStream(response.body),
        };
      });
    },

    /** T1.8: LiteLLM's own liveness check, asked at most every 10 s. */
    async reachable() {
      const now = Date.now();
      if (lastProbe && now - lastProbe.at < PROBE_CACHE_MS) return lastProbe.up;
      const up = await fetchFn(`${config.url}/health/liveliness`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) }).then(
        (r) => r.ok,
        () => false,
      );
      lastProbe = { at: now, up };
      return up;
    },

    /**
     * All the keys share a team, which holds the overall cap, so any key can read it. Each alias's
     * key carries that alias's own daily cap, and reads its own spend.
     */
    async spend() {
      const entries = Object.entries(config.keys);
      if (entries.length === 0) return null;
      const read = (key: string, path: string) =>
        fetchFn(`${config.url}${path}`, { headers: authorized(key), signal: AbortSignal.timeout(SPEND_TIMEOUT_MS) }).then((r) => {
          if (!r.ok) throw new GatewayError("gateway_error");
          return r.json() as Promise<Record<string, unknown>>;
        });
      type KeyInfo = { info?: { team_id?: string; spend?: number; max_budget?: number | null } };
      try {
        const infos = await Promise.all(entries.map(([, key]) => (read(key, "/key/info") as Promise<KeyInfo>).catch(() => null)));
        const teamId = infos.find((i) => i?.info?.team_id)?.info?.team_id;
        if (!teamId) return null;
        const team = (await read(entries[0]![1], `/team/info?team_id=${encodeURIComponent(teamId)}`)) as {
          team_info?: { spend?: number; max_budget?: number };
        };
        const capUsd = team.team_info?.max_budget;
        if (typeof capUsd !== "number") return null;
        const todayUsd = team.team_info?.spend ?? 0;
        const aliases: AliasSpend[] = [];
        entries.forEach(([alias], i) => {
          const info = infos[i]?.info;
          if (typeof info?.max_budget !== "number") return;
          const spent = info.spend ?? 0;
          aliases.push({ alias, todayUsd: spent, capUsd: info.max_budget, state: spendState(spent, info.max_budget) });
        });
        const state = spendState(todayUsd, capUsd);
        return { todayUsd, capUsd, warning: state !== "ok", state, aliases };
      } catch {
        return null;
      }
    },
  };
}

/** The gateway for work that only some agents may do. Null: any of them. */
export const onlyAgents = (gateway: Gateway, only: { agents: string[]; pastPlan: string[] } | null): Gateway =>
  only ? { ...gateway, stream: (alias, messages, signal, options) => gateway.stream(alias, messages, signal, { ...options, agents: only.agents, pastPlan: only.pastPlan }) } : gateway;

/**
 * The gateway with a span for every model call: chat replies, summaries, titles and next steps alike (landscape
 * review pick 1). The span ends when the stream does, so it times the whole answer. Counts only, never words.
 */
export function tracedGateway(gateway: Gateway, tracing: () => Tracer = tracer): Gateway {
  return {
    ...gateway,
    async stream(alias, messages, signal, options) {
      const t = tracing();
      if (!t.enabled) return gateway.stream(alias, messages, signal, options);
      const span = t.start(
        `chat ${alias}`,
        {
          "gen_ai.operation.name": "chat",
          "gen_ai.request.model": alias,
          "gen_ai.request.message_count": messages.length,
          "gen_ai.request.tool_count": options?.tools?.length ?? 0,
          "warpcore.local_only": options?.localOnly ?? false,
          "warpcore.thinking": options?.thinking === false ? "off" : "default",
        },
        SpanKind.client,
      );
      let opened: GatewayStream;
      try {
        opened = await gateway.stream(alias, messages, signal, options);
      } catch (err) {
        span.end(errorType(err));
        throw err;
      }
      span.set({ "gen_ai.response.model": opened.model, "warpcore.routing": opened.routing });
      async function* chunks() {
        let toolCalls = 0;
        let failure: string | undefined;
        try {
          for await (const chunk of opened.chunks) {
            if ("usage" in chunk) {
              span.set({
                "gen_ai.usage.input_tokens": chunk.usage.inputTokens,
                "gen_ai.usage.output_tokens": chunk.usage.outputTokens,
                "warpcore.cost_usd": chunk.usage.costUsd,
              });
            } else if ("toolCalls" in chunk) {
              toolCalls += chunk.toolCalls.length;
            }
            yield chunk;
          }
        } catch (err) {
          failure = signal.aborted ? "cancelled" : errorType(err);
          throw err;
        } finally {
          span.set({ "warpcore.tool_calls": toolCalls });
          // A reader that stopped early (Stop) ends here too, through the generator's return.
          span.end(failure ?? (signal.aborted ? "cancelled" : undefined));
        }
      }
      return { ...opened, chunks: chunks() };
    },
  };
}
