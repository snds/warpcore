import { describe, expect, it } from "vitest";
import { type Gateway, GatewayError, tracedGateway } from "./gateway";
import { createTracer, noopTracer, tracerFromEnv } from "./telemetry";

type Sent = { url: string; body: { resourceSpans: { resource: unknown; scopeSpans: { spans: SentSpan[] }[] }[] } };
type SentSpan = { traceId: string; spanId: string; parentSpanId?: string; name: string; kind: number; attributes: { key: string; value: Record<string, unknown> }[]; status: { code: number; message?: string } };

function collector(ok = true) {
  const sent: Sent[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(null, { status: ok ? 200 : 503 });
  }) as unknown as typeof globalThis.fetch;
  const spans = () => sent.flatMap((s) => s.body.resourceSpans.flatMap((r) => r.scopeSpans.flatMap((x) => x.spans)));
  return { sent, fetch, spans };
}
const attr = (span: SentSpan, key: string) => {
  const value = span.attributes.find((a) => a.key === key)?.value;
  return value ? Object.values(value)[0] : undefined;
};

describe("tracer", () => {
  it("is off without an endpoint, and off with one that isn't http", () => {
    expect(tracerFromEnv({})).toBe(noopTracer);
    expect(tracerFromEnv({ OTEL_EXPORTER_OTLP_ENDPOINT: "traces:6006" })).toBe(noopTracer);
    expect(tracerFromEnv({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://traces:6006" }).enabled).toBe(true);
  });

  it("sends OTLP JSON to /v1/traces, children under their parent, across awaits", async () => {
    const c = collector();
    const t = createTracer({ endpoint: "http://traces:6006/", service: "warpcore-api", version: "1.2.3", fetch: c.fetch });
    await t.run("reply", { "session.id": "s1" }, async () => {
      await new Promise((r) => setTimeout(r, 1));
      await t.run("tool start_task", { "gen_ai.tool.name": "start_task" }, async () => "ok");
    });
    await t.flush();
    expect(c.sent[0]!.url).toBe("http://traces:6006/v1/traces");
    const [tool, reply] = c.spans();
    expect(reply!.name).toBe("reply");
    expect(tool!.traceId).toBe(reply!.traceId);
    expect(tool!.parentSpanId).toBe(reply!.spanId);
    expect(reply!.parentSpanId).toBeUndefined();
    expect(attr(reply!, "session.id")).toBe("s1");
    expect(JSON.stringify(c.sent[0]!.body.resourceSpans[0]!.resource)).toContain("warpcore-api");
  });

  it("marks a failure with a code and never the error's message", async () => {
    const c = collector();
    const t = createTracer({ endpoint: "http://traces:6006", service: "s", fetch: c.fetch });
    await expect(t.run("reply", {}, async () => { throw new GatewayError("budget_exceeded"); })).rejects.toThrow();
    await expect(t.run("reply", {}, async () => { throw new Error("the person's secret words"); })).rejects.toThrow();
    await t.flush();
    const [a, b] = c.spans();
    expect(a!.status).toEqual({ code: 2, message: "budget_exceeded" });
    expect(b!.status).toEqual({ code: 2, message: "Error" });
    expect(JSON.stringify(c.sent)).not.toContain("secret");
  });

  it("keeps spans for the next try while the collector is down", async () => {
    const down = collector(false);
    const t = createTracer({ endpoint: "http://traces:6006", service: "s", fetch: down.fetch, maxQueued: 2 });
    for (const name of ["a", "b", "c"]) t.start(name).end();
    const quiet = console.error;
    console.error = () => {};
    await t.flush();
    console.error = quiet;
    await t.flush();
    // Two tries, each with the newest two spans.
    expect(down.sent.map((s) => s.body.resourceSpans[0]!.scopeSpans[0]!.spans.map((x) => x.name))).toEqual([["b", "c"], ["b", "c"]]);
  });
});

describe("tracedGateway", () => {
  const fake = (fail = false): Gateway => ({
    aliases: () => [],
    spend: async () => null,
    stream: async () => {
      if (fail) throw new GatewayError("unreachable");
      return {
        model: "ollama_chat/qwen3-coder:30b",
        routing: "primary",
        chunks: (async function* () {
          yield { text: "private words" };
          yield { toolCalls: [{ id: "c1", name: "start_task", arguments: "{\"secret\":1}" }] };
          yield { usage: { inputTokens: 120, outputTokens: 40, costUsd: 0 } };
        })(),
      };
    },
  });

  it("times the whole answer, with counts and never the words", async () => {
    const c = collector();
    const t = createTracer({ endpoint: "http://traces:6006", service: "s", fetch: c.fetch });
    const gateway = tracedGateway(fake(), () => t);
    const stream = await gateway.stream("coding", [{ role: "user", content: "hello there" }], new AbortController().signal, { tools: [{ name: "start_task", description: "", parameters: {} }] });
    for await (const _ of stream.chunks) void _;
    await t.flush();
    const [span] = c.spans();
    expect(span!.name).toBe("chat coding");
    expect(span!.kind).toBe(3);
    expect(attr(span!, "gen_ai.response.model")).toBe("ollama_chat/qwen3-coder:30b");
    expect(attr(span!, "gen_ai.usage.input_tokens")).toBe("120");
    expect(attr(span!, "warpcore.tool_calls")).toBe("1");
    expect(attr(span!, "gen_ai.request.tool_count")).toBe("1");
    const all = JSON.stringify(c.sent);
    for (const words of ["hello there", "private words", "secret"]) expect(all).not.toContain(words);
  });

  it("ends the span when the call fails, and passes straight through when tracing is off", async () => {
    const c = collector();
    const t = createTracer({ endpoint: "http://traces:6006", service: "s", fetch: c.fetch });
    await expect(tracedGateway(fake(true), () => t).stream("general", [], new AbortController().signal)).rejects.toThrow();
    await t.flush();
    expect(c.spans()[0]!.status).toEqual({ code: 2, message: "unreachable" });
    const inner = fake();
    const stream = await tracedGateway(inner, () => noopTracer).stream("general", [], new AbortController().signal);
    expect(stream.model).toBe("ollama_chat/qwen3-coder:30b");
  });

  it("ends a stream its reader stopped early, as cancelled when Stop was pressed", async () => {
    const c = collector();
    const t = createTracer({ endpoint: "http://traces:6006", service: "s", fetch: c.fetch });
    const abort = new AbortController();
    const stream = await tracedGateway(fake(), () => t).stream("general", [], abort.signal);
    for await (const _ of stream.chunks) {
      void _;
      abort.abort();
      break;
    }
    await t.flush();
    expect(c.spans()[0]!.status).toEqual({ code: 2, message: "cancelled" });
  });
});
