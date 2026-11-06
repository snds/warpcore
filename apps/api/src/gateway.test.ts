import { describe, expect, it } from "vitest";
import { createGateway, GatewayError, type GatewayChunk } from "./gateway";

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

describe("a work conversation", () => {
  const requestBody = async (options?: { localOnly?: boolean }) => {
    let sent: Record<string, unknown> = {};
    const fetchFn = (async (_url: string, init: RequestInit) => {
      sent = JSON.parse(init.body as string) as Record<string, unknown>;
      return new Response(sse("data: [DONE]\n"));
    }) as unknown as typeof fetch;
    await createGateway({ url: "http://gateway", keys: KEYS }, fetchFn).stream("draft", [{ role: "user", content: "hi" }], signal, options);
    return sent;
  };

  it("turns fallbacks off, so it can't reach a hosted provider", async () => {
    expect((await requestBody({ localOnly: true })).disable_fallbacks).toBe(true);
  });

  it("leaves them on otherwise", async () => {
    expect((await requestBody()).disable_fallbacks).toBeUndefined();
  });
});

describe("spend", () => {
  const withTeam = (team: unknown, ok = true) =>
    createGateway({ url: "http://gateway", keys: KEYS }, async (url) =>
      String(url).includes("/key/info")
        ? Response.json({ info: { team_id: "t1" } })
        : Response.json(team, { status: ok ? 200 : 500 }),
    );

  it("warns from 80% of the team's cap", async () => {
    expect(await withTeam({ team_info: { spend: 7.99, max_budget: 10 } }).spend()).toEqual({ todayUsd: 7.99, capUsd: 10, warning: false });
    expect(await withTeam({ team_info: { spend: 8, max_budget: 10 } }).spend()).toEqual({ todayUsd: 8, capUsd: 10, warning: true });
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
