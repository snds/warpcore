import { afterEach, describe, expect, it, vi } from "vitest";
import { createModelDoor, type KeyRoute, type ModelDoor } from "./model-door";

const ROUTE: KeyRoute = { provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1", key: "sk-real", model: "openrouter/qwen/q", wire: "qwen/q", price: null };
const doors: ModelDoor[] = [];
afterEach(() => doors.splice(0).forEach((it) => it.stop()));

/** Answers like OpenRouter, in pieces that don't end where a line does. */
const reply = (usage: object) => {
  const text = `event: response.created\ndata: {"type":"response.created","response":{"usage":null}}\n\nevent: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response: { usage } })}\n\n`;
  const at = text.length - 40;
  return new Response(new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode(text.slice(0, at))), c.enqueue(new TextEncoder().encode(text.slice(at))), c.close()) }), { headers: { "content-type": "text/event-stream" } });
};
const setUp = async ({ usage = { input_tokens: 10, output_tokens: 5, cost: 0.3 } as object, route = ROUTE as KeyRoute | null, capUsd = 0.5 } = {}) => {
  const fetchFn = vi.fn<typeof fetch>(async () => reply(usage));
  const onUsed = vi.fn();
  const door = createModelDoor({ route: () => route, onUsed, fetchFn });
  doors.push(door);
  const pass = await door.keys.issue({ taskId: "t", alias: "coding", capUsd, ttlSeconds: 1 });
  const url = await door.url();
  const ask = (path = "/v1/responses", key = pass, method = "POST") => fetch(`${url}${path}`, { method, headers: { authorization: `Bearer ${key}` }, ...(method === "POST" && { body: JSON.stringify({ model: "something-dear", input: "hi" }) }) });
  return { door, pass, ask, fetchFn, onUsed };
};

describe("the door to a person's models", () => {
  it("puts in the real key and the model, passes the answer on whole, and counts it", async () => {
    const t = await setUp();
    expect(await t.door.spendOf(t.pass)).toBeNull();
    const answer = await t.ask();
    expect(await answer.text()).toContain("response.completed");
    const [url, init] = t.fetchFn.mock.calls[0]!;
    expect(url).toBe("https://openrouter.ai/api/v1/responses");
    expect(init!.headers).toMatchObject({ authorization: "Bearer sk-real" });
    expect(JSON.parse(String(init!.body))).toMatchObject({ model: "qwen/q", input: "hi" });
    expect(t.onUsed).toHaveBeenCalledExactlyOnceWith({ provider: "openrouter", model: "openrouter/qwen/q", inputTokens: 10, outputTokens: 5, costUsd: 0.3 });
    expect(await t.door.keys.revoke("t", t.pass)).toBe(0.3);
    expect((await t.ask()).status).toBe(401);
  });

  it("stops at the task's cap, and at once when nobody can tell what an answer cost", async () => {
    const t = await setUp();
    for (const status of [200, 200, 402]) {
      const it = await t.ask();
      expect(it.status).toBe(status);
      await it.text();
    }
    expect(t.fetchFn).toHaveBeenCalledTimes(2);
    expect((await (await setUp({ capUsd: 0 })).ask()).status).toBe(402);
    const unknown = await setUp({ usage: { input_tokens: 1, output_tokens: 1 } });
    await (await unknown.ask()).text();
    expect((await unknown.ask()).status).toBe(402);
    const priced = await setUp({ usage: { input_tokens: 10, output_tokens: 10 }, route: { ...ROUTE, price: { input: 0.01, output: 0.01 } } });
    await (await priced.ask()).text();
    expect(await priced.door.spendOf(priced.pass)).toBeCloseTo(0.2);
  });

  it("opens for nothing else: another pass, address or way of asking, or a provider taken away", async () => {
    const t = await setUp();
    expect((await t.ask(undefined, "guess")).status).toBe(401);
    expect((await t.ask("/v1/keys")).status).toBe(404);
    expect((await t.ask("/v1/responses", t.pass, "GET")).status).toBe(404);
    expect((await (await setUp({ route: null })).ask()).status).toBe(403);
    expect(t.fetchFn).not.toHaveBeenCalled();
  });

  it("says so when the provider can't be reached", async () => {
    const door = createModelDoor({ route: () => ROUTE, onUsed: () => undefined, fetchFn: async () => Promise.reject(new Error("sk-real")) });
    doors.push(door);
    const pass = await door.keys.issue({ taskId: "t", alias: "coding", capUsd: 1, ttlSeconds: 1 });
    const it = await fetch(`${await door.url()}/v1/responses`, { method: "POST", headers: { authorization: `Bearer ${pass}` }, body: "{}" });
    expect(it.status).toBe(502);
    expect(await it.text()).not.toContain("sk-real");
  });
});
