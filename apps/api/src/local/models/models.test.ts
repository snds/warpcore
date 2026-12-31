import { GatewayError } from "../../gateway";
import { spawn } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, GatewayStream } from "../../gateway";
import { createSealer } from "../../sources/seal";
import { jobsFor, lookForApps, type ModelApp } from "./apps";
import { CLOUD } from "./catalog";
import { asPrompt, createClaudeCode, readLine, signInState } from "./claude-code";
import { createChatGpt } from "./chatgpt";
import { createCopilot } from "./copilot";
import { createGrok } from "./grok";
import { noHelper, type Helper } from "./helper";
import { createLocalModels } from "./models";
import type { AgentsThere } from "./server-agents";
import { createOnline } from "./online";
import { ask, command, environment } from "./programs";
import { NO_TOOLS_OF_ITS_OWN } from "../../prompt/written-tools";

const secret = Buffer.alloc(32, 7).toString("base64");
const never = new AbortController().signal;
const hi: ChatMessage[] = [{ role: "system", content: "Be brief." }, { role: "user", content: "Hi" }];
let dir: string;
beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), "warpcore-models-"))));
afterEach(() => rm(dir, { recursive: true, force: true }));

/** A stand-in for the real program: signed in once `signed-in` exists, and it answers with what it was given. */
async function program(answer: "ok" | "limit" | "slow" | "pays" | "calls" = "ok") {
  const file = join(dir, "claude");
  await writeFile(
    file,
    `#!${process.execPath}
const fs = require("node:fs"), path = require("node:path"), args = process.argv.slice(2);
const flag = path.join(${JSON.stringify(dir)}, "signed-in");
const say = (it) => console.log(JSON.stringify(it));
if (args[0] === "auth" && args[1] === "status") say({ loggedIn: fs.existsSync(flag), loginExpiresAt: null });
else if (args[0] === "auth") { console.log("Open https://claude.ai/oauth/authorize?code=true"); setTimeout(() => fs.writeFileSync(flag, ""), 60); }
else if (args.includes("--input-format")) {
  require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
    const { request_id, request } = JSON.parse(line);
    const refuses = request.subtype === "get_usage" && fs.existsSync(path.join(${JSON.stringify(dir)}, "refuses"));
    say({ type: "control_response", response: { subtype: refuses ? "error" : "success", request_id, response: request.subtype === "get_usage" ? { rate_limits_available: true, rate_limits: { five_hour: { utilization: 40, resets_at: null } } } : {} } });
  });
}
else {
  const system = fs.readFileSync(args[args.indexOf("--system-prompt-file") + 1], "utf8");
  const prompt = fs.readFileSync(0, "utf8");
  if (${JSON.stringify(answer)} === "limit") say({ type: "result", subtype: "error", is_error: true });
  else {
    say({ type: "system", subtype: "init" });
    say({ type: "stream_event", event: { type: "message_start", message: { model: "claude-sonnet-test" } } });
    const text = (text) => say({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
    if (${JSON.stringify(answer)} === "pays") say({ type: "rate_limit_event", rate_limit_info: { status: "allowed", rateLimitType: "five_hour", overageStatus: "allowed", isUsingOverage: true } });
    if (${JSON.stringify(answer)} === "calls") text("On it." + system.match(/<warpcore-call key="\\w+"/)[0] + ' name="linear_get-issue_2">{"id":"SEA-1"}</warpcore-call>' + (system.includes("find_skills") ? "" : "missing"));
    else text(system + "|" + prompt + "|" + args[args.indexOf("--model") + 1]);
    if (${JSON.stringify(answer)} === "slow") setInterval(() => text("."), 20);
    else say({ type: "result", subtype: "success", is_error: false, total_cost_usd: 1, usage: { input_tokens: 2, cache_read_input_tokens: 3, output_tokens: 4 } });
  }
}
`,
  );
  await chmod(file, 0o755);
  return file;
}
const claude = async (answer?: Parameters<typeof program>[0], here = true) => {
  const file = await program(answer);
  return createClaudeCode({ folder: join(dir, "run"), parts: { find: async () => (here ? file : null), ask, spawn } });
};
const signIn = () => writeFile(join(dir, "signed-in"), "");

const ollama = (models: string[], state: ModelApp["state"] = "ready"): ModelApp => ({ id: "ollama", label: "Ollama", baseUrl: "http://127.0.0.1:11434/v1", state, models });
const sse = (...lines: unknown[]) => new Response(`${lines.map((it) => `data: ${JSON.stringify(it)}\n\n`).join("")}data: [DONE]\n\n`);
const words = (text: string) => sse({ choices: [{ delta: { content: text } }] }, { usage: { prompt_tokens: 10, completion_tokens: 20 } });
const read = async (stream: GatewayStream) => {
  let text = "";
  let usage: unknown = null;
  for await (const chunk of stream.chunks) {
    if ("text" in chunk) text += chunk.text;
    if ("usage" in chunk) usage = chunk.usage;
  }
  return { text, usage };
};
const models = async (over: { claude?: Awaited<ReturnType<typeof claude>>; chatGpt?: ReturnType<typeof createChatGpt>; helper?: Helper; apps?: ModelApp[]; fetchFn?: typeof fetch; keys?: boolean; online?: () => Promise<boolean>; server?: AgentsThere; look?: () => Promise<ModelApp[]>; starting?: boolean } = {}) => {
  const it = createLocalModels({
    file: join(dir, "models.json"),
    sealer: over.keys === false ? null : createSealer(secret),
    claudeCode: over.claude ?? (await claude("ok", false)),
    chatGpt: over.chatGpt ?? createChatGpt({ folder: join(dir, "chatgpt"), parts: { find: async () => null, own: async () => null, download: () => Promise.reject(new Error("no")) } }),
    copilot: createCopilot({ folder: join(dir, "copilot"), parts: { own: async () => null, download: () => Promise.reject(new Error("no")) } }),
    grok: createGrok({ folder: join(dir, "grok"), parts: { own: async () => null, download: () => Promise.reject(new Error("no")) } }),
    helper: over.helper ?? noHelper(),
    signedInUrl: "http://127.0.0.1:47310/signed-in/openrouter",
    fetchFn: over.fetchFn ?? (async () => words("hello")),
    look: over.look ?? (async () => over.apps ?? []),
    online: over.online ?? (async () => true),
    server: () => over.server ?? null,
  });
  const started = it.start();
  if (!over.starting) await started;
  return it;
};

describe("the agents on the person's own server", () => {
  const line = (...pieces: object[]) => new Response(pieces.map((it) => `data: ${JSON.stringify(it)}\n\n`).join(""));
  const agent = (id: string, label: string, over = {}) => ({ id, label, plan: "free" as const, trains: false, aliases: [{ alias: "general", model: `${id}/m` }, { alias: "unknown-job", model: "x" }], usageUrl: null, left: "unavailable" as const, limits: [], extra: null, credits: null, ...over });
  const limits = [{ id: "server-cap", period: "day" as const, hours: null, model: null, leftPercent: 40, dollars: { left: 4, total: 10 }, resetsAt: null, level: "ok" as const }];
  const there = (over: Partial<AgentsThere> = {}) => {
    const asked: string[] = [];
    const it: AgentsThere = {
      agents: () => ({ agents: [agent("anthropic", "Claude", { plan: "paid", left: "known", limits }), agent("groq", "Groq"), agent("c-1a2b", "My box")], names: ["Claude", "Groq", "My box"], trains: false, aliases: [] }),
      askAgent: async (body) => (asked.push(body.agent!), line({ model: `${body.agent}/m`, routing: "primary" }, { text: "from there" }, { done: true })),
      ...over,
    };
    return { ...it, asked };
  };
  const listed = async (it: Awaited<ReturnType<typeof models>>, id: string) => (await it.providers.list()).providers.filter((p) => p.id === id);

  it("are each listed once, in place of the one not connected here, and answer by name", async () => {
    const it = await models({ server: there() });
    expect(await listed(it, "groq")).toEqual([expect.objectContaining({ connected: true, onServer: true, label: "Groq", aliases: [{ alias: "general", model: "groq/m" }] })]);
    expect((await listed(it, "gemini"))[0]).toMatchObject({ connected: false });
    expect(it.order("general")).toEqual(expect.arrayContaining(["anthropic", "groq", "c-1a2b"]));
    const stream = await it.gateway.stream("general", hi, never, { agents: ["groq"] });
    expect(stream).toMatchObject({ provider: "groq", model: "groq/m", routing: "primary" });
    expect((await read(stream)).text).toBe("from there");
  });

  it("say what the server says is left on each", async () => {
    const it = await models({ server: there() });
    const by = Object.fromEntries((await it.agents()).map((a) => [a.id, a]));
    expect(await by.anthropic!.read!()).toMatchObject({ left: "known", limits });
    expect(await by.groq!.read!()).toEqual({ left: "unavailable" });
  });

  it("give way to a key of the same provider's on this computer", async () => {
    const server = there();
    const it = await models({ server });
    await it.providers.connect("groq", { apiKey: "gsk_a-key-of-my-own" });
    expect((await listed(it, "groq"))[0]!.onServer).toBeUndefined();
    await read(await it.gateway.stream("general", hi, never, { agents: ["groq"] }));
    expect(server.asked).toEqual([]);
  });

  it("come after what's on this computer, and step in when that can't answer", async () => {
    const it = await models({ apps: [ollama(["llama"])], fetchFn: async () => new Response(null, { status: 500 }), server: there() });
    expect(it.order("general")[0]).toBe("ollama");
    expect(await it.gateway.stream("general", hi, never)).toMatchObject({ provider: "groq", routing: "fallback" });
  });

  it("never see a chat that stays on this computer, nor work in a repo", async () => {
    const server = there();
    const it = await models({ server });
    await expect(it.gateway.stream("general", hi, never, { localOnly: true })).rejects.toThrow();
    expect(server.asked).toEqual([]);
    expect(it.keyRoute("groq", "general")).toBeNull();
  });

  it("can each be turned off and on again, and go when the sign-in ends", async () => {
    let signedIn = true;
    const base = there();
    const it = await models({ server: { ...base, agents: () => (signedIn ? base.agents() : null) } });
    await it.providers.disconnect("groq");
    expect([it.can("groq", "general"), it.can("anthropic", "general")]).toEqual([false, true]);
    await expect(it.providers.edit("anthropic", { label: "Mine" })).rejects.toThrow();
    await it.providers.restore("groq");
    expect(it.can("groq", "general")).toBe(true);
    signedIn = false;
    expect((await listed(it, "groq"))[0]).toMatchObject({ connected: false });
    expect(await listed(it, "c-1a2b")).toEqual([]);
  });

  it("aren't listed from a server that can only be asked by job", async () => {
    const it = await models({ server: there({ agents: () => ({ names: ["Claude"], trains: false, aliases: [{ alias: "general", model: "m" }] }) }) });
    expect((await listed(it, "anthropic"))[0]).toMatchObject({ connected: false });
  });
});

describe("with no internet", () => {
  const down = async () => false;

  it("asks the model that runs here at once, not Claude Code, which would keep trying", async () => {
    await signIn();
    const it = await models({ claude: await claude("slow"), apps: [ollama(["llama"])], online: down });
    const stream = await it.gateway.stream("general", hi, never);
    expect(stream).toMatchObject({ model: "ollama/llama", routing: "fallback" });
    // "Strongest" has no model here of its own.
    expect((await it.gateway.stream("strongest", hi, never)).model).toBe("ollama/llama");
  });

  it("leaves out a model here that a budget left out", async () => {
    await signIn();
    const it = await models({ claude: await claude(), apps: [ollama(["llama"])], online: down });
    await expect(it.gateway.stream("general", hi, never, { agents: ["claude-code"] })).rejects.toMatchObject({ code: "offline" });
  });

  it("says it's offline when nothing here can answer", async () => {
    await signIn();
    const it = await models({ claude: await claude(), online: down });
    await expect(it.gateway.stream("general", hi, never)).rejects.toMatchObject({ code: "offline" });
  });

  it("doesn't look at all when only what's here would be asked", async () => {
    const online = vi.fn(down);
    const it = await models({ apps: [ollama(["llama"])], online });
    expect(await it.gateway.stream("general", hi, never)).toMatchObject({ model: "ollama/llama", routing: "primary" });
    expect(online).not.toHaveBeenCalled();
  });

  it("one address that answers is enough, and a no is asked again soon", async () => {
    let now = 0;
    const up = new Set(["b"]);
    const reach = vi.fn(async (host: string) => up.has(host));
    const online = createOnline({ reach, env: {}, now: () => now });
    expect(await online(["a", "b"])).toBe(true);
    up.clear();
    expect(await online(["a", "b"])).toBe(true);
    now = 31_000;
    expect(await online(["a", "b"])).toBe(false);
    up.add("a");
    now += 3_000;
    expect(await online(["a", "b"])).toBe(true);
    expect(await createOnline({ reach: down, env: { HTTPS_PROXY: "http://proxy" } })(["a"])).toBe(true);
  });
});

describe("Claude Code on this computer", () => {
  it("reads whether there's a sign-in, and nothing else about it", () => {
    expect(signInState('{"loggedIn":true}')).toBe("ready");
    expect(signInState('{"loggedIn":false,"loginExpiresAt":null}')).toBe("signed-out");
    expect(signInState('{"loggedIn":true,"loginExpiresAt":"2026-01-01T00:00:00Z"}', Date.parse("2026-01-02"))).toBe("expired");
    expect(signInState("error: unknown command")).toBe("signed-out");
    expect(signInState(null)).toBe("signed-out");
  });

  it("answers a chat with the person's plan, so it has no cost", async () => {
    await signIn();
    const it = await models({ claude: await claude() });
    const stream = await it.gateway.stream("strongest", hi, never);
    expect([stream.model, stream.routing]).toEqual(["claude-code/claude-sonnet-test", "primary"]);
    expect(await read(stream)).toEqual({ text: `Be brief.\n\n${NO_TOOLS_OF_ITS_OWN}|Hi|opus`, usage: { inputTokens: 5, outputTokens: 4, costUsd: null, estimatedUsd: 1 } });
    expect((await read(await it.gateway.stream("general", hi, never, { thinking: false }))).text).toMatch(/\|haiku$/);
  });

  it("gives the plan's agent every tool a chat has, and turns what it writes into calls", async () => {
    await signIn();
    const it = await models({ claude: await claude("calls") });
    const tools = ["linear_get-issue_2", "find_skills"].map((name) => ({ name, description: `Does ${name}.`, parameters: { type: "object" } }));
    const got = [];
    for await (const chunk of (await it.gateway.stream("strongest", hi, never, { tools })).chunks) got.push(chunk);
    expect(got.map((it) => ("text" in it ? it.text : "")).join("")).toBe("On it.");
    expect(got.flatMap((it) => ("toolCalls" in it ? it.toolCalls : []))).toEqual([{ id: expect.any(String), name: "linear_get-issue_2", arguments: '{"id":"SEA-1"}' }]);
  });

  it("stops where Claude Code would go on past the plan at the person's cost, unless a budget covers that", async () => {
    await signIn();
    const it = await models({ claude: await claude("pays") });
    const ask = async (pastPlan?: string[]) => (await read(await it.gateway.stream("strongest", hi, never, { pastPlan }))).text;
    await expect(ask()).rejects.toThrow();
    await expect(ask(["chatgpt"])).rejects.toThrow();
    expect(await ask(["claude-code"])).toBe(`Be brief.\n\n${NO_TOOLS_OF_ITS_OWN}|Hi|opus`);
  });

  it("says what's left of the plan without asking a model, and fails when it no longer answers that", async () => {
    await signIn();
    const it = await models({ claude: await claude() });
    const mine = async () => (await it.agents()).find((a) => a.id === "claude-code")!;
    expect(await mine()).toMatchObject({ name: "Claude Code", kind: "plan", cost: "estimate", connected: true });
    expect(await (await mine()).read!()).toMatchObject({ left: "known", limits: [{ id: "five_hour", leftPercent: 60 }] });
    await writeFile(join(dir, "refuses"), "");
    await expect((await mine()).read!()).rejects.toThrow();
  });

  it("stops the program when the reply is stopped", async () => {
    await signIn();
    const it = await models({ claude: await claude("slow") });
    const stop = new AbortController();
    const stream = await it.gateway.stream("general", hi, stop.signal);
    setTimeout(() => stop.abort(), 80);
    await expect(read(stream)).rejects.toThrow(/abort/i);
  });

  it("starts its own sign-in, keeps the page's address while it waits, and is added once it's done", async () => {
    const it = await models({ claude: await claude() });
    expect((await it.thisComputer.status()).claudeCode.state).toBe("signed-out");
    expect(it.gateway.aliases()).toEqual([]);
    expect((await it.thisComputer.signIn()).claudeCode.state).toBe("signing-in");
    await vi.waitFor(async () => expect((await it.thisComputer.status()).claudeCode.signInUrl).toBe("https://claude.ai/oauth/authorize?code=true"));
    await vi.waitFor(async () => expect((await it.thisComputer.status()).claudeCode).toEqual({ state: "ready", signInUrl: null, failed: null }), 3_000);
    expect(it.gateway.aliases().map((a) => a.alias)).toEqual(["general", "coding", "strongest"]);
  });

  it("keeps earlier turns apart from the newest message", () => {
    expect(asPrompt([...hi, { role: "assistant", content: "Hello" }, { role: "user", content: "And?" }])).toEqual({
      system: "Be brief.",
      prompt: '<conversation_so_far>\n<turn from="Person">\nHi\n</turn>\n<turn from="You">\nHello\n</turn>\n</conversation_so_far>\n\nAnd?',
    });
    expect(readLine("not json")).toBeNull();
    expect(readLine('{"type":"something_new"}')).toBeNull();
  });

  it("passes on none of this server's keys, and quotes npm's Windows starter", () => {
    vi.stubEnv("SOURCES_KEY", "s");
    vi.stubEnv("WARPCORE_LOCAL_KEY", "k");
    vi.stubEnv("ANTHROPIC_BASE_URL", "http://elsewhere");
    expect(Object.keys(environment()).filter((it) => /SOURCES|WARPCORE|ANTHROPIC/.test(it))).toEqual([]);
    expect(command("C:\\a b\\claude.cmd", ["-p", ""]).args.at(-1)).toBe('""C:\\a b\\claude.cmd" "-p" """');
    vi.unstubAllEnvs();
  });
});

describe("models on this computer", () => {
  it("says it's still looking as the app opens, with whoever is ready first already there", async () => {
    await signIn();
    let found = (_: ModelApp[]) => undefined as void;
    const it = await models({ claude: await claude(), look: () => new Promise((resolve) => (found = resolve)), starting: true });
    expect([it.gateway.looking!(), it.gateway.aliases()]).toEqual([true, []]);
    // The slowest hasn't said yet.
    await vi.waitFor(() => expect(it.gateway.aliases()[0]).toMatchObject({ model: "claude-code/sonnet" }), 3_000);
    expect(it.gateway.looking!()).toBe(true);
    found([ollama(["qwen3:8b"])]);
    await vi.waitFor(() => expect(it.gateway.looking!()).toBe(false));
    expect(it.gateway.aliases()[0]).toMatchObject({ fallback: "ollama/qwen3:8b" });
  });

  it("adds what it finds, biggest chat model first, and one made for code for code", async () => {
    const fetchFn = async (url: unknown) => {
      if (!String(url).includes("11434")) throw new Error("refused");
      return Response.json({ models: [{ name: "small:1b", size: 1 }, { name: "nomic-embed-text", size: 99 }, { name: "qwen3-coder:30b", size: 18 }, { name: "qwen3:8b", size: 5 }] });
    };
    const [found, studio] = await lookForApps(fetchFn as typeof fetch, async () => false);
    expect(found).toMatchObject({ state: "ready", models: ["qwen3-coder:30b", "qwen3:8b", "small:1b"] });
    expect(studio!.state).toBe("missing");
    expect(jobsFor(found!)).toEqual([{ alias: "general", model: "ollama/qwen3:8b" }, { alias: "coding", model: "ollama/qwen3-coder:30b" }]);
    expect((await lookForApps((async () => Promise.reject(new Error("refused"))) as typeof fetch, async () => true)).map((a) => a.state)).toEqual(["off", "off"]);
  });

  it("goes to the next provider when the first can't answer, and says so", async () => {
    await signIn();
    const it = await models({ claude: await claude("limit"), apps: [ollama(["qwen3:8b"])] });
    expect(it.gateway.aliases()[0]).toMatchObject({ model: "claude-code/sonnet", fallback: "ollama/qwen3:8b" });
    const stream = await it.gateway.stream("general", hi, never);
    expect([stream.model, stream.routing, (await read(stream)).text]).toEqual(["ollama/qwen3:8b", "fallback", "hello"]);
  });

  it("never leaves this computer for a chat that mustn't", async () => {
    await signIn();
    const sent: string[] = [];
    const fetchFn = (async (url: unknown) => (sent.push(String(url)), words("x"))) as typeof fetch;
    const it = await models({ claude: await claude(), apps: [ollama(["qwen3:8b"])], fetchFn });
    await it.providers.connect("groq", { apiKey: "gsk_test_key" });
    sent.length = 0;
    // Claude Code comes first, and the chat can still be had here.
    expect(it.gateway.aliases()[0]).toMatchObject({ model: "claude-code/sonnet", local: "ollama/qwen3:8b" });
    expect((await it.gateway.stream("general", hi, never, { localOnly: true })).model).toBe("ollama/qwen3:8b");
    await it.providers.disconnect("ollama");
    expect(it.gateway.aliases()[0]).not.toHaveProperty("local");
    await expect(it.gateway.stream("general", hi, never, { localOnly: true })).rejects.toThrow("gateway_error");
    expect(sent).toEqual(["http://127.0.0.1:11434/v1/chat/completions"]);
  });

  it("remembers what was turned off, and brings it back when asked", async () => {
    const apps = [ollama(["qwen3:8b"])];
    await (await models({ apps })).providers.disconnect("ollama");
    const again = await models({ apps });
    expect((await again.providers.list()).providers.find((p) => p.id === "ollama")!.connected).toBe(false);
    expect((await again.thisComputer.status()).answers).toBe(false);
    await again.providers.restore("ollama");
    expect((await again.thisComputer.status()).answers).toBe(true);
  });
});

describe("cloud providers with a key", () => {
  it("knows each one's chat address", () => {
    expect(Object.fromEntries(CLOUD.map((it) => [it.id, it.baseUrl]))).toEqual({
      anthropic: "https://api.anthropic.com/v1",
      groq: "https://api.groq.com/openai/v1",
      cloudflare: "https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/v1",
      openrouter: "https://openrouter.ai/api/v1",
      gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
      deepinfra: "https://api.deepinfra.com/v1/openai",
    });
  });

  it("checks a key, keeps it sealed, and uses it after a restart", async () => {
    const calls: { url: string; auth: string | null; body: unknown }[] = [];
    const fetchFn = (async (url: unknown, init: RequestInit) => {
      calls.push({ url: String(url), auth: new Headers(init.headers).get("authorization"), body: init.body ? JSON.parse(String(init.body)) : null });
      return words("hello");
    }) as typeof fetch;
    const list = await (await models({ fetchFn })).providers.connect("groq", { apiKey: "gsk_test_key" });
    expect(list.providers.find((p) => p.id === "groq")).toMatchObject({ connected: true, plan: "free" });
    expect(JSON.stringify(list)).not.toContain("gsk_test_key");
    expect(await readFile(join(dir, "models.json"), "utf8")).not.toContain("gsk_test_key");
    const again = await models({ fetchFn });
    await read(await again.gateway.stream("general", hi, never));
    expect(calls.map((it) => [it.url, it.auth])).toEqual([
      ["https://api.groq.com/openai/v1/models", "Bearer gsk_test_key"],
      ["https://api.groq.com/openai/v1/chat/completions", "Bearer gsk_test_key"],
    ]);
    expect(calls[1]!.body).toMatchObject({ model: "openai/gpt-oss-120b", stream: true });
    expect(calls[1]!.body).not.toHaveProperty("max_tokens");
  });

  it("refuses a wrong key, and any key when there's nowhere safe to keep it", async () => {
    const refused = await models({ fetchFn: (async () => new Response("", { status: 401 })) as typeof fetch });
    await expect(refused.providers.connect("anthropic", { apiKey: "sk-ant-wrong" })).rejects.toThrow("key_rejected");
    const bare = await models({ keys: false });
    await expect(bare.providers.connect("groq", { apiKey: "gsk_test_key" })).rejects.toThrow("unavailable");
    expect((await bare.thisComputer.status()).canKeepKeys).toBe(false);
  });

  it("works out what a paid model cost, and tries one that may train on prompts last", async () => {
    const it = await models({ apps: [ollama(["qwen3:8b"])] });
    await it.providers.connect("gemini", { apiKey: "AIza_test_key" });
    await it.providers.connect("openrouter", { apiKey: "sk-or-test-key" });
    await it.providers.edit("openrouter", { plan: "paid" });
    await it.providers.reorder("general", ["gemini", "openrouter", "ollama"]);
    expect([it.gateway.aliases()[0]!.model, it.gateway.aliases()[0]!.fallback]).toEqual(["openrouter/qwen/qwen3.6-35b-a3b", "gemini/gemini-3.8-flash"]);
    expect((await read(await it.gateway.stream("general", hi, never))).usage).toMatchObject({ costUsd: 10 * 1e-7 + 20 * 9e-7 });
  });

  it("signs in to OpenRouter with a code only it can use, once", async () => {
    const fetchFn = (async (url: unknown) => (String(url).endsWith("/auth/keys") ? Response.json({ key: "sk-or-from-sign-in" }) : new Response("{}"))) as typeof fetch;
    const it = await models({ fetchFn });
    const url = new URL(await it.thisComputer.openRouter());
    const state = new URL(url.searchParams.get("callback_url")!).searchParams.get("state")!;
    expect((await it.providers.finishSignIn(state, "code")).providers.find((p) => p.id === "openrouter")!.connected).toBe(true);
    await expect(it.providers.finishSignIn(state, "code")).rejects.toThrow("invalid");
  });

  it("adds an endpoint of the person's own, and only an encrypted one unless they allow their network", async () => {
    const it = await models();
    const own = { label: "Box", baseUrl: "http://10.0.0.5:8000/v1", trains: false, allowLocal: false, models: { general: "some-model" } };
    await expect(it.providers.add(own)).rejects.toThrow("local_address");
    const list = await it.providers.add({ ...own, allowLocal: true });
    expect(list.providers.find((p) => p.custom)).toMatchObject({ label: "Box", connected: true });
    expect((await it.gateway.stream("general", hi, never)).model).toBe("some-model");
  });
});

describe("the built-in helper", () => {
  const helper = (works = true): Helper => ({
    ...noHelper(),
    ready: () => true,
    stream: async () => {
      if (!works) throw new GatewayError("unreachable");
      return { model: "helper", routing: "primary", chunks: (async function* () { yield { text: "from the helper" }; })() };
    },
  });
  const ollama: ModelApp[] = [{ id: "ollama", state: "ready", models: ["llama3"] } as unknown as ModelApp];

  it("does the small jobs, and gives way when it can't", async () => {
    const it = await models({ helper: helper(), apps: ollama });
    expect((await read(await it.gateway.stream("general", hi, never, { helper: "first", localOnly: true }))).text).toBe("from the helper");
    const broken = await models({ helper: helper(false), apps: ollama });
    expect((await read(await broken.gateway.stream("general", hi, never, { helper: "first" }))).text).toBe("hello");
  });

  it("is the last to ask for a summary", async () => {
    const it = await models({ helper: helper(), apps: ollama });
    expect((await read(await it.gateway.stream("general", hi, never, { helper: "last" }))).text).toBe("hello");
    const down = await models({ helper: helper(), apps: ollama, fetchFn: async () => new Response("", { status: 500 }) });
    const stream = await down.gateway.stream("general", hi, never, { helper: "last" });
    expect(stream.routing).toBe("fallback");
    expect((await read(stream)).text).toBe("from the helper");
  });

  it("never answers a chat, and isn't counted as something that can", async () => {
    const it = await models({ helper: helper() });
    await expect(it.gateway.stream("general", hi, never)).rejects.toThrow();
    expect(it.gateway.aliases()).toEqual([]);
    expect((await it.thisComputer.status()).answers).toBe(false);
  });
});

describe("a budget's agents", () => {
  it("are the only ones asked, in its order, and nobody else when they can't answer", async () => {
    const asked: string[] = [];
    const fetchFn = (async (url: string | URL | Request) => {
      const { host } = new URL(String(url));
      asked.push(host);
      return host.includes("groq") && !String(url).endsWith("/models") ? new Response("", { status: 500 }) : words("hello");
    }) as typeof fetch;
    const it = await models({ fetchFn, apps: [ollama(["qwen3:8b"])] });
    await it.providers.connect("groq", { apiKey: "gsk_test_key" });
    expect([it.can("groq", "general"), it.can("chatgpt", "general")]).toEqual([true, false]);
    asked.length = 0;
    expect((await it.gateway.stream("general", hi, never, { agents: ["groq", "ollama"] })).routing).toBe("fallback");
    expect(asked).toEqual(["api.groq.com", "127.0.0.1:11434"]);
    await expect(it.gateway.stream("general", hi, never, { agents: ["groq"] })).rejects.toThrow();
    await expect(it.gateway.stream("general", hi, never, { agents: [] })).rejects.toThrow();
  });
});
