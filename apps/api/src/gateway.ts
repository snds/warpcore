import { spendState, type AliasInfo, type AliasSpend, type Spend } from "@warpcore/contracts";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
export type Usage = { inputTokens: number | null; outputTokens: number | null; costUsd: number | null };
export type GatewayChunk = { text: string } | { usage: Usage };
export type GatewayStream = { model: string; routing: "primary" | "fallback"; chunks: AsyncIterable<GatewayChunk> };

export type StreamOptions = {
  /** Turns off every fallback, for a conversation that mustn't reach a cloud account. */
  localOnly?: boolean;
  /**
   * False asks the model not to think first, for short background calls with a time limit (summaries, titles). Sent as
   * `reasoning_effort: "none"`: LiteLLM turns it into Ollama's `think: false` and Anthropic's disabled thinking, and drops
   * it for a model that has no such setting (CP-f, 2026-11-22).
   */
  thinking?: false;
};

export type Gateway = {
  aliases: () => AliasInfo[];
  stream: (alias: string, messages: ChatMessage[], signal: AbortSignal, options?: StreamOptions) => Promise<GatewayStream>;
  spend: () => Promise<Spend | null>;
  /** T1.8: whether the gateway answers at all. False means no model, fallbacks included, can reply. */
  reachable?: () => Promise<boolean>;
};

/** Failures carry a code and never the gateway's own text, which can quote a person's messages. */
export class GatewayError extends Error {
  override name = "GatewayError";
  constructor(readonly code: "budget_exceeded" | "gateway_error" | "unreachable") {
    super(code);
  }
}

/** Covers even a long reply, and bounds what one can cost. Reasoning counts towards it. */
const MAX_REPLY_TOKENS = 16_000;
const SPEND_TIMEOUT_MS = 3_000;
const PROBE_TIMEOUT_MS = 2_000;
const PROBE_CACHE_MS = 10_000;

type RawChunk = {
  error?: { type?: string };
  choices?: { delta?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
};

const toError = async (response: Response) => {
  const body = (await response.json().catch(() => null)) as RawChunk | null;
  return new GatewayError(body?.error?.type === "budget_exceeded" ? "budget_exceeded" : "gateway_error");
};

/** The gateway's stream, without its framing. Ending without `[DONE]` means it was cut off. */
async function* parse(body: ReadableStream<Uint8Array>): AsyncGenerator<GatewayChunk> {
  const decoder = new TextDecoder();
  const reader = body.getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      const chunk = JSON.parse(data) as RawChunk;
      if (chunk.error) throw new GatewayError(chunk.error.type === "budget_exceeded" ? "budget_exceeded" : "gateway_error");
      const content = chunk.choices?.[0]?.delta?.content;
      if (content) yield { text: content };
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

/** LiteLLM, through keys that each reach one alias and carry that alias's daily cap. */
export function createGateway(
  config: { url: string; keys: Record<string, string>; aliases?: AliasInfo[] },
  fetchFn: typeof fetch = fetch,
): Gateway {
  const authorized = (key: string) => ({ authorization: `Bearer ${key}`, "content-type": "application/json" });
  let lastProbe: { at: number; up: boolean } | null = null;

  return {
    aliases: () => config.aliases ?? [],

    async stream(alias, messages, signal, options) {
      const key = config.keys[alias];
      if (!key) throw new GatewayError("gateway_error");
      let response: Response;
      try {
        response = await fetchFn(`${config.url}/v1/chat/completions`, {
          method: "POST",
          headers: authorized(key),
          signal,
          body: JSON.stringify({
            model: alias,
            messages,
            stream: true,
            stream_options: { include_usage: true },
            max_tokens: MAX_REPLY_TOKENS,
            ...(options?.localOnly && { disable_fallbacks: true }),
            ...(options?.thinking === false && { reasoning_effort: "none" }),
          }),
        });
      } catch (err) {
        // A stop is a stop. Anything else before an answer means the gateway itself can't be reached (T1.8).
        if (signal.aborted) throw err;
        throw new GatewayError("unreachable");
      }
      if (!response.ok || !response.body) throw await toError(response);
      return {
        model: response.headers.get("x-litellm-model-name") ?? alias,
        routing: Number(response.headers.get("x-litellm-attempted-fallbacks") ?? 0) > 0 ? "fallback" : "primary",
        chunks: parse(response.body),
      };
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
