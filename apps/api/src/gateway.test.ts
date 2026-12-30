import { describe, expect, it } from "vitest";
import { createGateway, GatewayError, type GatewayChunk, type StreamOptions, wireMessages } from "./gateway";

const KEYS = { draft: "key-draft", frontier: "key-frontier" };
const signal = new AbortController().signal;

const sse = (...lines: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of lines) controller.enqueue(new TextEncoder().encode(line));
      controller.close();
    },
  });

const chunk = (body: unknown) => `data: ${JSON.stringify(body)}\n\n`;
const text = (content: string) => chunk({ choices: [{ delta: { content } }] });
const DONE = "data: [DONE]\n\n";

const gatewayReturning = (response: Response) => createGateway({ url: "http://gateway", keys: KEYS }, async () => response);

const collect = async (chunks: AsyncIterable<GatewayChunk>) => {
  const seen: GatewayChunk[] = [];
  for await (const c of chunks) seen.push(c);
  return seen;
};

describe("stream", () => {
  it("sends the alias's own key, and reads the model and routing from the headers", async () => {
    let sent: RequestInit | undefined;
    const gateway = createGateway({ url: "http://gateway", keys: KEYS }, async (_url, init) => {
      sent = init;
      return new Response(sse(DONE), { headers: { "x-litellm-model-name": "anthropic/claude-sonnet-5-5", "x-litellm-attempted-fallbacks": "1" } });
    });
    const stream = await gateway.stream("frontier", [{ role: "user", content: "hi" }], signal);
    expect(stream).toMatchObject({ model: "anthropic/claude-sonnet-5-5", routing: "fallback" });
    expect((sent?.headers as Record<string, string>).authorization).toBe("Bearer key-frontier");
    expect(JSON.parse(sent?.body as string)).toMatchObject({ model: "frontier", stream: true, max_tokens: expect.any(Number) });
  });

  it("sends the rules as one message at the start, and a later one as a turn", () => {
    const wire = wireMessages([{ role: "system", content: "One." }, { role: "system", content: "Two." }, { role: "user", content: "Hi" }, { role: "assistant", content: "Hel" }, { role: "system", content: "Go on." }]);
    expect(wire).toEqual([{ role: "system", content: "One.\n\nTwo." }, { role: "user", content: "Hi" }, { role: "assistant", content: "Hel" }, { role: "user", content: "Go on." }]);
    expect(wireMessages([{ role: "user", content: "Hi" }])).toEqual([{ role: "user", content: "Hi" }]);
    expect(wireMessages([{ role: "system", content: "Only." }])).toEqual([{ role: "system", content: "Only." }]);
  });

  it("yields text and usage, skipping reasoning, across chunk boundaries", async () => {
    const whole = text("hel") + chunk({ choices: [{ delta: { reasoning_content: "thinking" } }] }) + text("lo");
    const usage = chunk({ choices: [], usage: { prompt_tokens: 3, completion_tokens: 2, cost: 0.5 } });
    const stream = await gatewayReturning(new Response(sse(whole.slice(0, 20), whole.slice(20), usage, DONE))).stream("draft", [], signal);
    expect(await collect(stream.chunks)).toEqual([
      { text: "hel" },
      { text: "lo" },
      { usage: { inputTokens: 3, outputTokens: 2, costUsd: 0.5 } },
    ]);
  });

  it("offers tools, gathers a call that arrives in pieces, and sends calls and results back in the OpenAI shape", async () => {
    let sent: RequestInit | undefined;
    const piece = (call: Record<string, unknown>) => chunk({ choices: [{ delta: { tool_calls: [call] } }] });
    const gateway = createGateway({ url: "http://gateway", keys: KEYS }, async (_url, init) => {
      sent = init;
      return new Response(sse(piece({ index: 0, id: "call_1", function: { name: "start_task", arguments: "" } }), piece({ index: 0, function: { arguments: '{"instructions":' } }), piece({ index: 0, function: { arguments: '"Write a haiku"}' } }), DONE));
    });
    const tools = [{ name: "start_task", description: "Start a task.", parameters: { type: "object" } }];
    const history = [
      { role: "user" as const, content: "Add a task" },
      { role: "assistant" as const, content: "", toolCalls: [{ id: "call_0", name: "start_task", arguments: "{}" }] },
      { role: "tool" as const, toolCallId: "call_0", content: '{"started":false}' },
    ];
    const stream = await gateway.stream("draft", history, signal, { tools });
    expect(await collect(stream.chunks)).toEqual([{ toolCalls: [{ id: "call_1", name: "start_task", arguments: '{"instructions":"Write a haiku"}' }] }]);
    const body = JSON.parse(sent?.body as string);
    expect(body.tools).toEqual([{ type: "function", function: tools[0] }]);
    expect(body.messages).toEqual([
      { role: "user", content: "Add a task" },
      { role: "assistant", content: null, tool_calls: [{ id: "call_0", type: "function", function: { name: "start_task", arguments: "{}" } }] },
      { role: "tool", tool_call_id: "call_0", content: '{"started":false}' },
    ]);
  });

  it("sends no tools when none are offered", async () => {
    let sent: RequestInit | undefined;
    const gateway = createGateway({ url: "http://gateway", keys: KEYS }, async (_url, init) => {
      sent = init;
      return new Response(sse(DONE));
    });
    await gateway.stream("draft", [{ role: "user", content: "hi" }], signal, { tools: [] });
    expect(JSON.parse(sent?.body as string)).not.toHaveProperty("tools");
  });

  it("treats a stream that ends without [DONE] as cut off", async () => {
    const stream = await gatewayReturning(new Response(sse(text("par")))).stream("draft", [], signal);
    await expect(collect(stream.chunks)).rejects.toBeInstanceOf(GatewayError);
  });

  it("recognises a spent budget, before the stream or during it", async () => {
    const spent = { error: { type: "budget_exceeded", message: "Key=sk-secret" } };
    await expect(gatewayReturning(Response.json(spent, { status: 422 })).stream("draft", [], signal)).rejects.toMatchObject({ code: "budget_exceeded" });
    const stream = await gatewayReturning(new Response(sse(chunk(spent)))).stream("draft", [], signal);
    await expect(collect(stream.chunks)).rejects.toMatchObject({ code: "budget_exceeded" });
  });

  it("never carries the gateway's own error text, which can quote a message", async () => {
    const quoted = { error: { type: "other", message: "failed on: my private message" } };
    const err = await gatewayReturning(Response.json(quoted, { status: 500 })).stream("draft", [], signal).catch((e: Error) => e);
    expect(err).toMatchObject({ code: "gateway_error" });
    expect((err as Error).message).not.toContain("private");
  });
});

const requestBody = async (options?: StreamOptions) => {
  let sent: Record<string, unknown> = {};
  const fetchFn = (async (_url: string, init: RequestInit) => {
    sent = JSON.parse(init.body as string) as Record<string, unknown>;
    return new Response(sse("data: [DONE]\n"));
  }) as unknown as typeof fetch;
  await createGateway({ url: "http://gateway", keys: KEYS }, fetchFn).stream("draft", [{ role: "user", content: "hi" }], signal, options);
  return sent;
};

describe("a work conversation", () => {
  it("turns fallbacks off, so it can't reach a hosted provider", async () => {
    expect((await requestBody({ localOnly: true })).disable_fallbacks).toBe(true);
  });

  it("leaves them on otherwise", async () => {
    expect((await requestBody()).disable_fallbacks).toBeUndefined();
  });
});

describe("a background call", () => {
  it("asks for no thinking in the form LiteLLM maps for every provider", async () => {
    const sent = await requestBody({ thinking: false });
    expect(sent.reasoning_effort).toBe("none");
    expect(sent).not.toHaveProperty("think");
  });

  it("leaves thinking to the model otherwise", async () => {
    expect(await requestBody()).not.toHaveProperty("reasoning_effort");
  });
});

describe("spend", () => {
  const withTeam = (team: unknown, ok = true, keyInfo: Record<string, unknown> = {}) =>
    createGateway({ url: "http://gateway", keys: KEYS }, async (url, init) => {
      if (!String(url).includes("/key/info")) return Response.json(team, { status: ok ? 200 : 500 });
      const key = new Headers(init?.headers).get("authorization")?.replace("Bearer ", "") ?? "";
      return Response.json({ info: { team_id: "t1", ...(keyInfo[key] as object) } });
    });

  it("warns from 80% of the team's cap, and pauses at 100%", async () => {
    expect(await withTeam({ team_info: { spend: 7.99, max_budget: 10 } }).spend()).toMatchObject({ todayUsd: 7.99, capUsd: 10, warning: false, state: "ok" });
    expect(await withTeam({ team_info: { spend: 8, max_budget: 10 } }).spend()).toMatchObject({ todayUsd: 8, capUsd: 10, warning: true, state: "warning" });
    expect(await withTeam({ team_info: { spend: 10, max_budget: 10 } }).spend()).toMatchObject({ warning: true, state: "paused" });
  });

  it("is paused with a $0 cap, before anything's spent", async () => {
    expect(await withTeam({ team_info: { spend: 0, max_budget: 0 } }).spend()).toMatchObject({ state: "paused" });
  });

  it("reads each alias's own cap and spend through that alias's key", async () => {
    const spend = await withTeam({ team_info: { spend: 9, max_budget: 20 } }, true, {
      "key-draft": { spend: 4, max_budget: 5 },
      "key-frontier": { spend: 5, max_budget: 5 },
    }).spend();
    expect(spend?.state).toBe("ok");
    expect(spend?.aliases).toEqual([
      { alias: "draft", todayUsd: 4, capUsd: 5, state: "warning" },
      { alias: "frontier", todayUsd: 5, capUsd: 5, state: "paused" },
    ]);
  });

  it("leaves out an alias whose key has no cap", async () => {
    const spend = await withTeam({ team_info: { spend: 0, max_budget: 10 } }, true, { "key-draft": { spend: 0, max_budget: 10 } }).spend();
    expect(spend?.aliases.map((a) => a.alias)).toEqual(["draft"]);
  });

  it("is null, not an error, when the gateway can't say", async () => {
    expect(await withTeam({}, false).spend()).toBeNull();
    expect(await withTeam({ team_info: {} }).spend()).toBeNull();
    const down = createGateway({ url: "http://gateway", keys: KEYS }, async () => {
      throw new TypeError("fetch failed");
    });
    expect(await down.spend()).toBeNull();
  });
});

describe("an unreachable gateway (T1.8)", () => {
  it("says so apart from a model's own failure, and its liveness check says so too", async () => {
    const down: typeof fetch = async () => {
      throw new TypeError("fetch failed");
    };
    const gateway = createGateway({ url: "http://gateway.test", keys: { general: "k" } }, down);
    await expect(gateway.stream("general", [], new AbortController().signal)).rejects.toMatchObject({ code: "unreachable" });
    expect(await gateway.reachable!()).toBe(false);
    const up = createGateway({ url: "http://gateway.test", keys: { general: "k" } }, async () => new Response("ok"));
    expect(await up.reachable!()).toBe(true);
  });
});
