import { describe, expect, it } from "vitest";
import type { AccessVariables } from "../access";
import { Hono } from "hono";
import { type Gateway, type GatewayChunk, GatewayError, type GatewayStream } from "../gateway";
import { askServer, YOUR_SERVER } from "../local/models/server-agents";
import { agentRoutes } from "./agent-routes";

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const hi = [{ role: "user" as const, content: "hi" }];
const tool = { name: "look", description: "Looks", parameters: { type: "object" } };

function server(answer: (...given: Parameters<Gateway["stream"]>) => Promise<GatewayStream>, over: { off?: boolean; stillHereMs?: number } = {}) {
  const gateway: Gateway = { aliases: () => [{ alias: "general", description: "", model: "groq/oss", fallback: "groq/oss" }], stream: answer, spend: async () => null };
  const provider = { keysUrl: "", plan: "free" as const, plans: [], trains: false, rateLimited: false, signIn: null, needsAccountId: false, custom: false, aliases: [{ alias: "general", model: "x" }] };
  const providers = { list: async () => ({ hidden: [], providers: [{ ...provider, id: "groq", label: "Groq", connected: true }, { ...provider, id: "gemini", label: "Gemini", connected: false, trains: true }] }) };
  const app = new Hono<{ Variables: AccessVariables }>().route("/", agentRoutes(gateway, providers, { off: false, ...over }));
  return { app, there: { agents: () => null, askAgent: async (body: unknown, signal: AbortSignal) => app.request("/ask", { method: "POST", body: JSON.stringify(body), signal }) } };
}
const says = (...given: GatewayChunk[]) => async (): Promise<GatewayStream> => ({ model: "groq/oss", routing: "primary", chunks: (async function* () { yield* given; })() });
const all = async (it: GatewayStream) => {
  const got: GatewayChunk[] = [];
  for await (const chunk of it.chunks) got.push(chunk);
  return got;
};
const never = new AbortController().signal;

describe("a server's agents, asked from the desktop app", () => {
  it("names who is connected, and no key or address", async () => {
    const answer = await server(says()).app.request("/");
    expect(await answer.json()).toEqual({ names: ["Groq"], trains: false, aliases: [{ alias: "general", model: "groq/oss" }] });
  });

  it("carries the answer whole: words, a tool's call, and what it used", async () => {
    const given: GatewayChunk[] = [{ text: "One\n\nline: é" }, { toolCalls: [{ id: "1", name: "look", arguments: "{}" }] }, { usage: { inputTokens: 3, outputTokens: 2, costUsd: 0.1 } }];
    let asked: Parameters<Gateway["stream"]> | null = null;
    const { there } = server((...it) => ((asked = it), says(...given)()));
    const opened = await askServer(there, "general", hi, never, { tools: [tool], thinking: false });
    expect(opened).toMatchObject({ model: "groq/oss", provider: YOUR_SERVER, routing: "primary" });
    expect(await all(opened)).toEqual(given);
    expect(asked![0]).toBe("general");
    expect(asked![1]).toEqual(hi);
    expect(asked![3]).toEqual({ tools: [tool], thinking: false });
  });

  it("says why it couldn't answer, before or partway", async () => {
    await expect(askServer(server(async () => Promise.reject(new GatewayError("budget_exceeded"))).there, "general", hi, never)).rejects.toMatchObject({ code: "budget_exceeded" });
    const cut = await askServer(server(async () => ({ model: "m", routing: "primary", chunks: (async function* () { yield { text: "a" }; throw new Error("the words of a prompt"); })() })).there, "general", hi, never);
    await expect(all(cut)).rejects.toMatchObject({ code: "gateway_error" });
  });

  it("keeps the line open while a model thinks, and gives up on a silent one", async () => {
    const slow = async () => (await wait(600), says({ text: "ok" })());
    expect(await all(await askServer(server(slow, { stillHereMs: 20 }).there, "general", hi, never, undefined, 400))).toEqual([{ text: "ok" }]);
    await expect(askServer(server(slow).there, "general", hi, never, undefined, 40)).rejects.toMatchObject({ code: "unreachable" });
  });

  it("stops the model when the person stops", async () => {
    let stopped = false;
    const stop = new AbortController();
    const { there } = server(async (_a, _m, signal) => ({
      model: "m",
      routing: "primary",
      chunks: (async function* () {
        yield { text: "a" };
        await new Promise<void>((done) => signal.addEventListener("abort", () => ((stopped = true), done())));
      })(),
    }));
    const opened = await askServer(there, "general", hi, stop.signal);
    for await (const _ of opened.chunks) break;
    await expect.poll(() => stopped).toBe(true);
  });

  it("refuses a job it doesn't have, and isn't there on the desktop app's own server", async () => {
    const ask = async (app: ReturnType<typeof server>["app"], body: unknown) => (await app.request("/ask", { method: "POST", body: JSON.stringify(body) })).status;
    expect(await ask(server(says()).app, { alias: "other", messages: hi })).toBe(400);
    expect(await ask(server(says()).app, { alias: "general", messages: hi, model: "x" })).toBe(400);
    expect(await ask(server(says(), { off: true }).app, { alias: "general", messages: hi })).toBe(404);
  });
});
