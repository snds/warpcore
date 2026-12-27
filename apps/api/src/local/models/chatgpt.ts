import { spawn, type ChildProcess } from "node:child_process";
import { access, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { ChatGptState, ThisComputer } from "@warpcore/contracts/this-computer";
import { z } from "zod";
import { GatewayError, type ChatMessage, type GatewayChunk, type GatewayStream } from "../../gateway";
import { fromChatGpt, type Reading } from "../../usage/limits";
import { asPrompt } from "./claude-code";
import { downloadCodex, ownCodex } from "./codex-program";
import { command, environment, findProgram } from "./programs";

/**
 * Chats answered on the person's ChatGPT plan, through OpenAI's own Codex program, which is how a plan's sign-in is
 * meant to be used outside ChatGPT. Codex signs in, keeps the sign-in and renews it; Warpcore never reads it.
 *
 * It runs from a folder of Warpcore's own, so the person's Codex settings, tools and history stay out of chats, and
 * Warpcore's stay out of theirs. As a chat model it gets nothing it can run: see `SETTINGS`.
 */
export const CHATGPT = "chatgpt";
/** The model is the one OpenAI recommends for the person's plan. A job only sets how hard it thinks. */
export const EFFORT: Record<string, "low" | "medium" | "high"> = { general: "medium", coding: "medium", strongest: "high" };
export const chatGptModels = Object.keys(EFFORT).map((alias) => ({ alias, model: `${CHATGPT}/auto` }));

/** Everything Codex has that Warpcore has no use for, in a chat or a repo. */
export const OFF = "apps browser_use browser_use_external browser_use_full_cdp_access computer_use daemon_auto_start daemon_updates external_agent_memory_import goals hooks image_generation in_app_browser memories plugins remote_plugin shell_snapshot skill_mcp_dependency_install sleep_tool tool_suggest view_image workspace_dependencies worktrees".split(" ");
/** What runs scripts and commands: off in a chat, and what work in a repo is done with. */
export const RUNNERS = ["code_mode_host", "shell_tool", "unified_exec"];
/** Written before every start, so nothing else can settle in it. */
const SETTINGS = `# Written by Warpcore. Your own Codex settings are in ~/.codex and aren't used here.
web_search = "disabled"
project_doc_max_bytes = 0
check_for_update_on_startup = false
include_environment_context = false
include_permissions_instructions = false
include_apps_instructions = false
include_collaboration_mode_instructions = false
[analytics]
enabled = false
[history]
persistence = "none"
[agents]
enabled = false
[skills]
include_instructions = false
[skills.bundled]
enabled = false
[features]
${[...OFF, ...RUNNERS].map((it) => `${it} = false`).join("\n")}
`;
const NO_TOOLS = "You can't run code, read files or use tools here. Answer in text.";
/** If one of these ever starts, the settings above no longer hold, so the reply stops there. */
const RUNS = new Set(["commandExecution", "fileChange", "mcpToolCall", "dynamicToolCall", "collabAgentToolCall"]);

const LOOK_AGAIN_MS = 5 * 60_000;
const SIGN_IN_MS = 10 * 60_000;
const DOWNLOAD_MS = 30 * 60_000;
const ANSWER_MS = 20_000;

const Message = z.object({ id: z.union([z.number(), z.string()]).optional(), method: z.string().optional(), params: z.unknown().optional(), result: z.unknown().optional(), error: z.unknown().optional() });
const Account = z.object({ account: z.object({ type: z.string() }).nullable() });
const Login = z.object({ authUrl: z.string().url().startsWith("https://auth.openai.com/") });
const LoginDone = z.object({ success: z.boolean() });
const Thread = z.object({ model: z.string().optional(), thread: z.object({ id: z.string() }) });
const Started = z.object({ item: z.object({ type: z.string(), id: z.string() }) });
const Delta = z.object({ itemId: z.string(), delta: z.string() });
const Used = z.object({ tokenUsage: z.object({ total: z.object({ inputTokens: z.number(), outputTokens: z.number() }) }) });
const TurnDone = z.object({ turn: z.object({ status: z.string() }) });

type Heard = { method: string; params: unknown };

/** Codex's `app-server`: a line of JSON each way. */
function talk(child: ChildProcess) {
  const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (why: Error) => void }>();
  const heard: Heard[] = [];
  let wake: (() => void) | null = null;
  let over = false;
  let last = 0;
  const say = (message: object) => child.stdin?.write(`${JSON.stringify(message)}\n`);
  const end = () => {
    over = true;
    for (const it of waiting.values()) it.reject(new Error("Codex ended"));
    waiting.clear();
    wake?.();
  };
  child.stdin?.on("error", () => undefined);
  child.stderr?.resume();
  child.once("error", end);
  child.once("close", end);
  createInterface({ input: child.stdout! }).on("line", (line) => {
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch {
      return;
    }
    const read = Message.safeParse(json);
    if (!read.success) return;
    const { id, method, params, result, error } = read.data;
    if (method !== undefined) {
      // It may ask for something (leave to run a command, a question). Nothing here is allowed to say yes.
      if (id !== undefined) say({ id, error: { code: -32601, message: "Not available here." } });
      else heard.push({ method, params });
      wake?.();
      return;
    }
    const it = waiting.get(Number(id));
    waiting.delete(Number(id));
    if (error !== undefined) it?.reject(new Error("Codex refused"));
    else it?.resolve(result);
  });
  const call = (method: string, params: object) =>
    new Promise<unknown>((resolve, reject) => {
      if (over) return reject(new Error("Codex ended"));
      const id = ++last;
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(new Error("Codex didn't answer"));
      }, ANSWER_MS);
      const done = <T>(then: (value: T) => void) => (value: T) => {
        clearTimeout(timer);
        then(value);
      };
      waiting.set(id, { resolve: done(resolve), reject: done(reject) });
      say({ id, method, params });
    });
  return {
    call,
    async hello() {
      await call("initialize", { clientInfo: { name: "warpcore", title: "Warpcore", version: "1" }, capabilities: null });
      say({ method: "initialized" });
    },
    /** What it says next, or null once it has ended. */
    async next(): Promise<Heard | null> {
      while (heard.length === 0 && !over) await new Promise<void>((resolve) => (wake = resolve));
      return heard.shift() ?? null;
    },
  };
}

export type ChatGptParts = { find: () => Promise<string | null>; own: typeof ownCodex; download: typeof downloadCodex };

export function createChatGpt({ folder, fetchFn = fetch, parts = { find: () => findProgram("codex"), own: ownCodex, download: downloadCodex } }: { folder: string; fetchFn?: typeof fetch; parts?: ChatGptParts }) {
  const home = join(folder, "home");
  const empty = join(folder, "empty");
  const programs = join(folder, "program");
  let state: Exclude<ChatGptState, "off"> = "signed-out";
  let signInUrl: string | null = null;
  let failed: ThisComputer["chatGpt"]["failed"] = null;
  let progress: number | null = null;
  let lookedAt = 0;
  let looking: Promise<void> | null = null;
  let busy: AbortController | null = null;
  let getting: Promise<string> | null = null;

  /** Warpcore's own copy, else the one the person has. */
  const program = async () => (await parts.own(programs)) ?? (await parts.find());

  /** For work in a repo, always Warpcore's own copy: its limits were checked against that version. The person's may be any. */
  const worker = async (): Promise<string> =>
    (await parts.own(programs, true)) ??
    (getting ??= parts.download(programs, { fetchFn, signal: AbortSignal.timeout(DOWNLOAD_MS), onProgress: () => undefined }).finally(() => (getting = null)));

  const start = async (file: string) => {
    await Promise.all([mkdir(home, { recursive: true, mode: 0o700 }), mkdir(empty, { recursive: true })]);
    await writeFile(join(home, "config.toml"), SETTINGS, { mode: 0o600 });
    const it = command(file, ["app-server"]);
    const child = spawn(it.file, it.args, { ...it.options, cwd: empty, env: { ...environment(), CODEX_HOME: home }, stdio: ["pipe", "pipe", "pipe"] });
    const codex = talk(child);
    try {
      await codex.hello();
    } catch (err) {
      child.kill();
      throw err;
    }
    return { child, codex };
  };

  const signedIn = async (): Promise<boolean> => {
    // No sign-in was ever kept, so there's nothing to start the program for.
    if (!(await access(join(home, "auth.json")).then(() => true, () => false))) return false;
    const file = await program();
    if (!file) return false;
    const { child, codex } = await start(file);
    try {
      return Account.parse(await codex.call("account/read", { refreshToken: false })).account?.type === "chatgpt";
    } finally {
      child.kill();
    }
  };

  const look = (): Promise<void> =>
    (looking ??= (async () => {
      if (busy) return;
      const is = await signedIn().catch(() => false);
      if (busy) return;
      state = is ? "ready" : "signed-out";
      if (is) failed = null;
      lookedAt = Date.now();
    })().finally(() => (looking = null)));

  /** Codex, wherever it comes from, that starts and answers. A copy too old to talk to is replaced by Warpcore's own. */
  const working = async (signal: AbortSignal) => {
    const found = await program();
    if (found) {
      const it = await start(found).catch(() => null);
      if (it) return it;
    }
    state = "installing";
    progress = 0;
    try {
      const file = await parts.download(programs, { fetchFn, signal: AbortSignal.any([signal, AbortSignal.timeout(DOWNLOAD_MS)]), onProgress: (part) => (progress = part) });
      return await start(file);
    } catch (err) {
      failed = "install";
      throw err;
    } finally {
      progress = null;
    }
  };

  const signInNow = async (signal: AbortSignal) => {
    const { child, codex } = await working(signal);
    const stop = () => child.kill();
    const timer = setTimeout(stop, SIGN_IN_MS);
    signal.addEventListener("abort", stop, { once: true });
    try {
      state = "signing-in";
      signInUrl = Login.parse(await codex.call("account/login/start", { type: "chatgpt" })).authUrl;
      for (let it = await codex.next(); ; it = await codex.next()) {
        if (!it) throw new Error("the sign-in ended");
        if (it.method !== "account/login/completed") continue;
        if (!LoginDone.parse(it.params).success) throw new Error("the sign-in didn't finish");
        return;
      }
    } catch (err) {
      failed = "sign-in";
      throw err;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      signInUrl = null;
      child.kill();
    }
  };

  return {
    look,
    status: () => ({ state, signInUrl, failed, progress }),
    ready: () => state === "ready",
    refresh: async () => {
      if (Date.now() - lookedAt > LOOK_AGAIN_MS) await look();
    },

    /** Gets Codex first if it isn't here, then opens OpenAI's sign-in. It goes on by itself; `status` says how far. */
    signIn(): void {
      if (busy) return;
      const mine = new AbortController();
      busy = mine;
      failed = null;
      state = "signing-in";
      void signInNow(mine.signal)
        .catch(() => undefined)
        .finally(async () => {
          busy = null;
          await looking;
          await look();
        });
    },

    /** This sign-in is Warpcore's own, so letting go of it ends it. */
    async signOut(): Promise<void> {
      busy?.abort();
      const file = await program();
      if (file && state === "ready") {
        const it = await start(file).catch(() => null);
        await it?.codex.call("account/logout", {}).catch(() => undefined);
        it?.child.kill();
      }
      await look();
    },

    /** What's left of the plan, as Codex reads it from OpenAI. It asks no model anything. */
    async left(): Promise<Reading> {
      const file = await program();
      if (!file) throw new Error("not here");
      const { child, codex } = await start(file);
      try {
        return fromChatGpt(await codex.call("account/rateLimits/read", {}));
      } finally {
        child.kill();
      }
    },

    /** For work in a repo: the program, and the folder that holds its sign-in, which only the program reads. */
    forWork: async (): Promise<{ file: string; home: string } | null> => (state === "ready" ? { file: await worker(), home } : null),
    /** The program alone, for work with another provider's models. */
    worker,

    stop: () => busy?.abort(),

    async stream(alias: string, messages: ChatMessage[], signal: AbortSignal, { quick }: { quick: boolean }): Promise<GatewayStream> {
      signal.throwIfAborted();
      const file = await program();
      const it = file && (await start(file).catch(() => null));
      if (!it) throw new GatewayError("unreachable");
      const { child, codex } = it;
      const stop = () => child.kill();
      signal.addEventListener("abort", stop, { once: true });
      const close = () => {
        signal.removeEventListener("abort", stop);
        child.kill();
      };
      const fail = (): never => {
        close();
        signal.throwIfAborted();
        // Most often the sign-in or the plan's limit. The next look says which; the next provider answers meanwhile.
        lookedAt = 0;
        throw new GatewayError("gateway_error");
      };

      let usage: Extract<GatewayChunk, { usage: unknown }>["usage"] = { inputTokens: null, outputTokens: null, costUsd: null };
      let speaking: string | null = null;
      /** The next words, or null once the reply is whole. */
      const next = async (): Promise<string | null> => {
        for (;;) {
          const heard = await codex.next();
          if (!heard) return fail();
          if (heard.method === "item/agentMessage/delta") {
            const { itemId, delta } = Delta.parse(heard.params);
            const gap = speaking !== null && speaking !== itemId ? "\n\n" : "";
            speaking = itemId;
            if (delta) return gap + delta;
          } else if (heard.method === "item/started") {
            const started = Started.safeParse(heard.params);
            if (started.success && RUNS.has(started.data.item.type)) return fail();
          } else if (heard.method === "thread/tokenUsage/updated") {
            const used = Used.safeParse(heard.params);
            // No cost: the plan pays.
            if (used.success) usage = { inputTokens: used.data.tokenUsage.total.inputTokens, outputTokens: used.data.tokenUsage.total.outputTokens, costUsd: null };
          } else if (heard.method === "error" && speaking === null) {
            // It would try again for a while. Nothing is said yet, so the next provider can answer sooner.
            return fail();
          } else if (heard.method === "turn/completed") {
            const done = TurnDone.safeParse(heard.params);
            return done.success && done.data.turn.status === "completed" ? null : fail();
          }
        }
      };

      let model = "auto";
      let first: string | null;
      try {
        const { system, prompt } = asPrompt(messages);
        const thread = Thread.parse(await codex.call("thread/start", { ephemeral: true, cwd: empty, sandbox: "read-only", approvalPolicy: "never", baseInstructions: `${system || "Answer the person."}\n\n${NO_TOOLS}` }));
        model = thread.model ?? model;
        await codex.call("turn/start", { threadId: thread.thread.id, effort: quick ? "low" : (EFFORT[alias] ?? "medium"), input: [{ type: "text", text: prompt, text_elements: [] }] });
        first = await next();
      } catch (err) {
        if (err instanceof GatewayError) throw err;
        return fail();
      }
      async function* chunks(): AsyncGenerator<GatewayChunk> {
        try {
          for (let text = first; text !== null; text = await next()) yield { text };
          yield { usage };
        } finally {
          close();
        }
      }
      return { model: `${CHATGPT}/${model}`, routing: "primary", chunks: chunks() };
    },
  };
}
export type ChatGpt = ReturnType<typeof createChatGpt>;
