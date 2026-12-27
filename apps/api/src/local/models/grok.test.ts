import { access, chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, GatewayStream } from "../../gateway";
import { createGrok, type GrokParts } from "./grok";
import { downloadGrok } from "./grok-program";

const never = new AbortController().signal;
const hi: ChatMessage[] = [{ role: "system", content: "Be brief." }, { role: "user", content: "Hi" }];
let dir: string;
beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), "warpcore-grok-"))));
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});
const own = (...path: string[]) => join(dir, "own", ...path);

/** Answers as Grok Build 1.0.116 does, in the lines it was seen to write. WAY and SEEN reach it as this process's own settings do. */
const standIn = async () => {
  const file = join(dir, "grok");
  await writeFile(
    file,
    `#!${process.execPath}
const fs = require("node:fs"), path = require("node:path"), args = process.argv.slice(2), home = process.env.GROK_HOME, way = process.env.WAY;
const login = path.join(home, "auth.json");
const say = (it) => console.log(JSON.stringify(it));
const value = (name) => args[args.indexOf(name) + 1];
if (args[0] === "login") {
  console.log("To sign in, open this URL in your browser:\\nhttps://auth.x.ai/oauth2/authorize?x=1");
  setTimeout(() => { if (way !== "closed") fs.writeFileSync(login, "{}"); process.exit(way === "closed" ? 1 : 0); }, 150);
} else if (args[0] === "logout") fs.rmSync(login, { force: true });
else if (args[0] === "agent") {
  require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
    const { id, method } = JSON.parse(line), on = fs.existsSync(login);
    say({ jsonrpc: "2.0", method: "_x.ai/mcp/servers_updated", params: {} });
    if (method === "_x.ai/billing" && !on) return say({ jsonrpc: "2.0", id, error: { code: -32000, message: "Authentication required" } });
    say({ jsonrpc: "2.0", id, result: method === "initialize" ? {} : method === "_x.ai/auth/info" ? { methodId: on ? "cached_token" : null } : { config: { creditUsagePercent: 37.5, currentPeriod: { type: "USAGE_PERIOD_TYPE_WEEKLY", end: "2026-12-28T00:00:00Z" }, onDemandCap: { val: 2000 }, onDemandUsed: { val: 345 } } } });
  });
} else {
  const kept = path.join(home, "sessions", encodeURIComponent(process.cwd()), "s1");
  fs.mkdirSync(kept, { recursive: true });
  fs.writeFileSync(path.join(kept, "..", "prompt_history.jsonl"), "x");
  if (process.env.SEEN) fs.writeFileSync(process.env.SEEN, JSON.stringify({ args, env: process.env, settings: fs.readFileSync(path.join(home, "config.toml"), "utf8") }));
  say({ type: "system", subtype: "init", session_id: "s1", model: "grok-test", tools: way === "loose" ? ["run_terminal_command"] : [] });
  if (way === "limit") say({ type: "result", subtype: "error_during_execution", is_error: true, errors: ["limit"] });
  else {
    const event = (event) => say({ type: "stream_event", event });
    event({ type: "message_start", message: { model: "grok-test" } });
    const text = (text) => event({ type: "content_block_delta", delta: { type: "text_delta", text } });
    if (way !== "silent") text(fs.readFileSync(value("--system-prompt-file"), "utf8").split("\\n")[0] + "|" + fs.readFileSync(value("--prompt-file"), "utf8") + "|" + value("--reasoning-effort"));
    if (way === "slow") setInterval(() => text("."), 20);
    else say({ type: "result", subtype: "success", is_error: false, total_cost_usd: 0, usage: { input_tokens: 8, cache_read_input_tokens: 3, output_tokens: 7 } });
  }
}
`,
  );
  await chmod(file, 0o755);
  return file;
};
const grok = async (way = "ok", over: Partial<GrokParts> = {}) => {
  vi.stubEnv("WAY", way);
  const file = await standIn();
  return createGrok({ folder: own(), parts: { own: async () => file, download: () => Promise.reject(new Error("no download")), ...over } });
};
const signedIn = async (way?: string) => {
  await mkdir(own("home"), { recursive: true });
  await writeFile(own("home", "auth.json"), "{}");
  const it = await grok(way);
  await it.look();
  return it;
};
const read = async (stream: GatewayStream) => {
  let text = "";
  let usage: unknown = null;
  for await (const chunk of stream.chunks) {
    if ("text" in chunk) text += chunk.text;
    if ("usage" in chunk) usage = chunk.usage;
  }
  return { text, usage };
};
const quick = { quick: false };

describe.runIf(process.platform !== "win32")("a Grok Build plan on this computer", () => {
  it("answers a chat with nothing it can run, says how much was used, and keeps none of it", async () => {
    vi.stubEnv("SEEN", join(dir, "seen"));
    vi.stubEnv("XAI_API_KEY", "x");
    const it = await signedIn();
    const reply = await it.stream("general", hi, never, quick);
    expect(reply.model).toBe("grok/grok-test");
    expect(await read(reply)).toEqual({ text: "Be brief.|Hi|medium", usage: { inputTokens: 11, outputTokens: 7, costUsd: null } });
    const { args, env, settings } = JSON.parse(await readFile(join(dir, "seen"), "utf8"));
    expect(args).toEqual(expect.arrayContaining(["--disallowed-tools", "dontAsk", "--no-subagents", "--disable-web-search"]));
    // A key here would be charged instead of the plan.
    expect(env).not.toHaveProperty("XAI_API_KEY");
    expect(env.GROK_HOME).toBe(own("home"));
    expect(settings).toMatch(/telemetry = false[^]*trace_upload = false[^]*\[compat\.claude\]\nagents = false\nhooks = false/);
    await vi.waitFor(async () => expect(await readdir(own("home", "sessions"))).toEqual([]));
    expect((await read(await it.stream("strongest", hi, never, { quick: true }))).text).toMatch(/\|low$/);
  });

  it("says what's left of the plan, and what was spent past it", async () => {
    expect(await (await signedIn()).left()).toEqual({
      left: "known",
      limits: [{ id: "plan", period: "week", hours: null, model: null, leftPercent: 62.5, dollars: null, resetsAt: "2026-12-28T00:00:00.000Z", level: "ok" }],
      extra: { on: true, spentUsd: 3.45, limitUsd: 20 },
      credits: null,
    });
  });

  it("hands over to the next provider at the plan's limit, when it says nothing, or when it could run something", async () => {
    for (const way of ["limit", "silent", "loose"])
      await expect(
        (async () => read(await (await signedIn(way)).stream("general", hi, never, quick)))(),
        way,
      ).rejects.toThrow("gateway_error");
  });

  it("stops when the person stops it", async () => {
    const stop = new AbortController();
    const reply = await (await signedIn("slow")).stream("general", hi, stop.signal, quick);
    await expect(
      (async () => {
        for await (const _ of reply.chunks) stop.abort();
      })(),
    ).rejects.toThrow(/abort/i);
  });

  it("signs in by its maker's page, and signs out when it's let go", async () => {
    const it = await grok();
    await it.look();
    expect(it.status().state).toBe("signed-out");
    await expect(it.left()).rejects.toThrow("Authentication required");
    it.signIn();
    await vi.waitFor(() => expect(it.status()).toMatchObject({ state: "signing-in", signInUrl: "https://auth.x.ai/oauth2/authorize?x=1" }));
    await vi.waitFor(() => expect(it.status()).toEqual({ state: "ready", signInUrl: null, failed: null, progress: null }));
    await it.signOut();
    expect(it.status().state).toBe("signed-out");
    const closed = await grok("closed");
    closed.signIn();
    await vi.waitFor(() => expect(closed.status()).toMatchObject({ state: "signed-out", failed: "sign-in" }));
  });

  it("keeps only the published Grok Build", async () => {
    const fetchFn = vi.fn(async () => new Response(brotliCompressSync("not it")));
    await expect(downloadGrok(join(dir, "program"), { fetchFn, signal: never, onProgress: () => {} })).rejects.toThrow("isn't the published Grok Build");
    await expect(access(join(dir, "program", "1.0.116"))).rejects.toThrow();
  });
});
