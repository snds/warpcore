import { access, chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, GatewayStream } from "../../gateway";
import { chatGptModels, createChatGpt, type ChatGptParts } from "./chatgpt";
import { createClaudeCode } from "./claude-code";
import { downloadCodex } from "./codex-program";
import { createCopilot } from "./copilot";
import { createGrok } from "./grok";
import { noHelper } from "./helper";
import { createLocalModels } from "./models";
import { ask } from "./programs";

const never = new AbortController().signal;
const hi: ChatMessage[] = [{ role: "system", content: "Be brief." }, { role: "user", content: "Hi" }];
let dir: string;
beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), "warpcore-chatgpt-"))));
afterEach(() => rm(dir, { recursive: true, force: true }));
const there = (file: string) => access(file).then(() => true, () => false);

type Way = "ok" | "limit" | "retry" | "runs" | "asks" | "slow" | "closed" | "old";
/** A stand-in for Codex's app-server. It's signed in once its own folder has an `auth.json`, and says back what it was given. */
async function codex(way: Way = "ok") {
  const file = join(dir, `codex-${way}`);
  await writeFile(
    file,
    `#!${process.execPath}
const fs = require("node:fs"), path = require("node:path"), way = ${JSON.stringify(way)};
if (way === "old") process.exit(2);
const auth = path.join(process.env.CODEX_HOME, "auth.json");
const say = (it) => console.log(JSON.stringify(it));
const tell = (method, params) => say({ method, params });
const word = (delta, itemId = "a") => tell("item/agentMessage/delta", { itemId, delta });
const over = (status) => tell("turn/completed", { turn: { status } });
let base;
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params, error } = JSON.parse(line);
  const answer = (result) => say({ id, result });
  if (method === "initialize") answer({});
  if (method === "account/read") answer({ account: fs.existsSync(auth) ? { type: "chatgpt" } : null });
  if (method === "account/rateLimits/read") answer({ rateLimits: { limitId: "codex", primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: null }, secondary: null } });
  if (method === "account/logout") { fs.rmSync(auth); answer({}); }
  if (method === "account/login/start") {
    answer({ type: "chatgpt", loginId: "1", authUrl: "https://auth.openai.com/oauth/authorize?x=1" });
    setTimeout(() => { if (way !== "closed") fs.writeFileSync(auth, "{}"); tell("account/login/completed", { success: way !== "closed" }); }, 80);
  }
  if (method === "thread/start") { base = params; answer({ model: "gpt-test", thread: { id: "t" } }); }
  if (method === "turn/start") {
    answer({});
    tell("item/started", { item: { type: "userMessage", id: "u" } });
    if (way === "limit") return over("failed");
    if (way === "retry") return tell("error", { willRetry: true });
    if (way === "runs") return tell("item/started", { item: { type: "commandExecution", id: "c" } });
    if (way === "asks") return say({ id: 99, method: "item/commandExecution/requestApproval", params: {} });
    word([base.baseInstructions, params.input[0].text, params.effort, base.sandbox, base.approvalPolicy].join("|"));
    if (way === "slow") return setInterval(() => word("."), 20);
    word("Two", "b");
    tell("thread/tokenUsage/updated", { tokenUsage: { total: { inputTokens: 5, outputTokens: 2 } } });
    over("completed");
  }
  if (id === 99 && error) { word("refused"); over("completed"); }
});
`,
  );
  await chmod(file, 0o755);
  return file;
}
const chatGpt = async (way?: Way, over: Partial<ChatGptParts> = {}) => {
  const file = await codex(way);
  return createChatGpt({ folder: join(dir, "own"), parts: { find: async () => file, own: async () => null, download: () => Promise.reject(new Error("no download")), ...over } });
};
const signedIn = async (way?: Way) => {
  await mkdir(join(dir, "own", "home"), { recursive: true });
  await writeFile(join(dir, "own", "home", "auth.json"), "{}");
  const it = await chatGpt(way);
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

describe("a ChatGPT plan on this computer", () => {
  it("says what's left of the plan", async () => {
    expect(await (await signedIn()).left()).toMatchObject({ left: "known", limits: [{ period: "hours", hours: 5, leftPercent: 75 }] });
  });

  it("answers a chat with nothing it can run, and says how much was used but no cost", async () => {
    const it = await signedIn();
    const reply = await it.stream("strongest", hi, never, { quick: false });
    expect(reply.model).toBe("chatgpt/gpt-test");
    expect(await read(reply)).toEqual({
      text: "Be brief.\n\nYou have no tools of your own here: you can't run code, open files or search. Answer in text.|Hi|high|read-only|never\n\nTwo",
      usage: { inputTokens: 5, outputTokens: 2, costUsd: null },
    });
    const settings = await readFile(join(dir, "own", "home", "config.toml"), "utf8");
    for (const off of ["shell_tool", "unified_exec", "code_mode_host", "apps", "plugins", "hooks"]) expect(settings).toContain(`\n${off} = false`);
  });

  it("hands over to the next provider when the plan's limit is reached, it can't connect, or something starts to run", async () => {
    for (const way of ["limit", "retry", "runs"] as const) {
      const it = await signedIn(way);
      await expect(it.stream("general", hi, never, { quick: true }), way).rejects.toThrow("gateway_error");
    }
  });

  it("says no to anything it asks for", async () => {
    const it = await signedIn("asks");
    expect((await read(await it.stream("general", hi, never, { quick: true }))).text).toBe("refused");
  });

  it("stops when the person stops it", async () => {
    const it = await signedIn("slow");
    const stop = new AbortController();
    const reply = await it.stream("general", hi, stop.signal, { quick: false });
    await expect(
      (async () => {
        for await (const _ of reply.chunks) stop.abort();
      })(),
    ).rejects.toThrow(/abort/i);
  });

  it("signs in by OpenAI's page, and signs out when it's let go", async () => {
    const it = await chatGpt();
    await it.look();
    expect(it.status().state).toBe("signed-out");
    it.signIn();
    await vi.waitFor(() => expect(it.status()).toMatchObject({ state: "signing-in", signInUrl: "https://auth.openai.com/oauth/authorize?x=1" }));
    await vi.waitFor(() => expect(it.status()).toEqual({ state: "ready", signInUrl: null, failed: null, progress: null }));
    await it.signOut();
    expect(it.status().state).toBe("signed-out");
    expect(await there(join(dir, "own", "home", "auth.json"))).toBe(false);
  });

  it("says when the sign-in was closed before it finished", async () => {
    const it = await chatGpt("closed");
    it.signIn();
    await vi.waitFor(() => expect(it.status()).toMatchObject({ state: "signed-out", failed: "sign-in" }));
  });

  it("gets its own Codex when there is none, or when the one here is too old", async () => {
    const good = await codex();
    for (const find of [async () => null, () => codex("old")]) {
      let finish = () => {};
      const download = vi.fn<ChatGptParts["download"]>(async (_, { onProgress }) => {
        onProgress(0.4);
        await new Promise<void>((resolve) => (finish = resolve));
        return good;
      });
      const it = await chatGpt("ok", { find, download });
      it.signIn();
      await vi.waitFor(() => expect(it.status()).toMatchObject({ state: "installing", progress: 0.4 }));
      finish();
      await vi.waitFor(() => expect(it.status().state).toBe("signing-in"));
      it.stop();
    }
    const offline = await chatGpt("ok", { find: async () => null });
    offline.signIn();
    await vi.waitFor(() => expect(offline.status()).toMatchObject({ state: "signed-out", failed: "install" }));
  });

  it("keeps only the published Codex", async () => {
    const body = "not Codex";
    const folder = join(dir, "program");
    const fetchFn = vi.fn(async () => new Response(body, { headers: { "content-length": String(body.length) } }));
    await expect(downloadCodex(folder, { fetchFn, signal: never, onProgress: () => {} })).rejects.toThrow("isn't the published Codex");
    expect(await readdir(folder)).toEqual([]);
  });

  it("works in a repo with its own Codex only, and gets the parts an older copy left out once", async () => {
    const good = await codex();
    const own = vi.fn<ChatGptParts["own"]>(async (_, whole) => (whole ? null : good));
    const download = vi.fn<ChatGptParts["download"]>(async () => good);
    expect(await (await chatGpt("ok", { own, download })).forWork()).toBeNull();
    await signedIn();
    const it = await chatGpt("ok", { own, download });
    await it.look();
    const both = await Promise.all([it.forWork(), it.forWork()]);
    expect(both).toEqual([{ file: good, home: join(dir, "own", "home") }, { file: good, home: join(dir, "own", "home") }]);
    expect(download).toHaveBeenCalledTimes(1);
  });
});

describe("a ChatGPT plan among the models here", () => {
  const all = async (gpt: ReturnType<typeof createChatGpt>) => {
    const it = createLocalModels({
      file: join(dir, "models.json"),
      sealer: null,
      claudeCode: createClaudeCode({ folder: join(dir, "claude"), parts: { find: async () => null, ask, spawn: () => { throw new Error("no"); } } }),
      chatGpt: gpt,
      copilot: createCopilot({ folder: join(dir, "copilot"), parts: { own: async () => null, download: () => Promise.reject(new Error("no")) } }),
      grok: createGrok({ folder: join(dir, "grok"), parts: { own: async () => null, download: () => Promise.reject(new Error("no")) } }),
      helper: noHelper(),
      signedInUrl: "http://127.0.0.1:47310/signed-in/openrouter",
      look: async () => [],
      online: async () => true,
    });
    await it.start();
    return it;
  };

  it("answers every job once signed in, never a chat kept to this computer, and Disconnect signs it out", async () => {
    const it = await all(await signedIn());
    expect(it.gateway.aliases().map((a) => a.alias)).toEqual(chatGptModels.map((m) => m.alias));
    expect((await it.gateway.stream("general", hi, never)).model).toBe("chatgpt/gpt-test");
    await expect(it.gateway.stream("general", hi, never, { localOnly: true })).rejects.toThrow("gateway_error");
    expect((await it.thisComputer.status()).answers).toBe(true);
    expect((await it.providers.disconnect("chatgpt")).providers.some((p) => p.id === "chatgpt")).toBe(false);
    expect(await it.thisComputer.status()).toMatchObject({ answers: false, chatGpt: { state: "signed-out" } });
  });
});
