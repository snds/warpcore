import { paysPastPlan } from "../../engines/claude-code-stream";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { ClaudeCodeState, ThisComputer } from "@warpcore/contracts/this-computer";
import { z } from "zod";
import { GatewayError, type ChatMessage, type GatewayChunk, type GatewayStream } from "../../gateway";
import { NO_TOOLS_OF_ITS_OWN } from "../../prompt/written-tools";
import { fromClaude, type Reading } from "../../usage/limits";
import { ask, command, environment, findProgram } from "./programs";

/**
 * Chats answered by the Claude Code that's already on this computer, signed in as the person, so their own Claude plan
 * pays. Anthropic lets a plan's sign-in be used in Claude Code itself and nowhere else, so Warpcore runs the program as
 * published and never reads, stores or passes on its sign-in (code.claude.com/docs/en/legal-and-compliance, 2026-12-22).
 *
 * As a chat model it gets no tools, none of the person's own settings, hooks or connectors, and an empty folder to run in.
 */
export const CLAUDE_CODE = "claude-code";

/** Quick background jobs (names, summaries) go to the smallest one. */
const MODELS: Record<string, string> = { general: "sonnet", coding: "sonnet", strongest: "opus" };
const SMALL = "haiku";
/** The model a job goes to, for a task too. */
export const claudeModelFor = (alias: string): string => MODELS[alias] ?? MODELS.general!;
export const claudeModels = Object.entries(MODELS).map(([alias, model]) => ({ alias, model: `${CLAUDE_CODE}/${model}` }));

const AuthStatus = z.object({ loggedIn: z.boolean(), loginExpiresAt: z.union([z.string(), z.number()]).nullish() });

/** Read from `claude auth status`, which says whether there is a sign-in and never what it is. */
export function signInState(said: string | null, now = Date.now()): "ready" | "expired" | "signed-out" {
  let json: unknown = null;
  try {
    json = JSON.parse(said ?? "");
  } catch {
    // An older version with no such command, or one that failed.
  }
  const parsed = AuthStatus.safeParse(json);
  if (!parsed.success) return "signed-out";
  const ends = parsed.data.loginExpiresAt == null ? Number.NaN : new Date(parsed.data.loginExpiresAt).getTime();
  if (ends < now) return "expired";
  return parsed.data.loggedIn ? "ready" : "signed-out";
}

const TITLES = { user: "Person", assistant: "You", tool: "Tool result" } as const;

/** One prompt for a program that takes one: what was said before, then the newest message as it is. */
export function asPrompt(messages: ChatMessage[]): { system: string; prompt: string } {
  const system = messages.filter((it) => it.role === "system").map((it) => it.content).join("\n\n");
  const turns = messages.filter((it) => it.role !== "system");
  const last = turns.at(-1);
  if (turns.length < 2 || last?.role !== "user") return { system, prompt: turns.map((it) => it.content).join("\n\n") };
  const before = turns.slice(0, -1).map((it) => `<turn from="${TITLES[it.role as keyof typeof TITLES]}">\n${it.content}\n</turn>`);
  return { system, prompt: `<conversation_so_far>\n${before.join("\n")}\n</conversation_so_far>\n\n${last.content}` };
}

const Usage = z.object({ input_tokens: z.number().optional(), cache_read_input_tokens: z.number().optional(), cache_creation_input_tokens: z.number().optional(), output_tokens: z.number().optional() });
const Line = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("stream_event"),
    event: z.object({
      type: z.string(),
      message: z.object({ model: z.string().optional() }).optional(),
      delta: z.object({ type: z.string().optional(), text: z.string().optional() }).optional(),
    }),
  }),
  z.object({ type: z.literal("result"), is_error: z.boolean().optional(), subtype: z.string().optional(), usage: Usage.optional(), total_cost_usd: z.number().nonnegative().optional() }),
]);

/** What a line of `--output-format stream-json` adds to the reply. Anything it doesn't know is skipped. */
export function readLine(raw: string): { model: string } | { text: string } | { done: GatewayChunk } | { failed: true } | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const line = Line.safeParse(json);
  if (!line.success) return null;
  if (line.data.type === "result") {
    if (line.data.is_error || (line.data.subtype ?? "success") !== "success") return { failed: true };
    const used = line.data.usage;
    const input = (used?.input_tokens ?? 0) + (used?.cache_read_input_tokens ?? 0) + (used?.cache_creation_input_tokens ?? 0);
    // No cost: the plan pays, and what the program prints is only what a key would have cost.
    const estimate = line.data.total_cost_usd;
    return { done: { usage: { inputTokens: used ? input : null, outputTokens: used?.output_tokens ?? null, costUsd: null, ...(estimate !== undefined && { estimatedUsd: estimate }) } } };
  }
  const { event } = line.data;
  if (event.type === "message_start") return { model: event.message?.model ?? "" };
  if (event.type === "content_block_delta" && event.delta?.type === "text_delta" && event.delta.text) return { text: event.delta.text };
  return null;
}

const Answer = z.object({ type: z.literal("control_response"), response: z.object({ subtype: z.string(), request_id: z.string(), response: z.unknown() }) });
/** The answer to one request, or null for any other line. */
function answerTo(id: string, raw: string): { response: unknown } | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const line = Answer.safeParse(json);
  if (!line.success || line.data.response.request_id !== id) return null;
  if (line.data.response.subtype !== "success") throw new Error("refused");
  return { response: line.data.response.response };
}

const LimitEvent = z.object({ type: z.literal("rate_limit_event"), rate_limit_info: z.object({ status: z.string(), rateLimitType: z.string() }) });
/** Its own word that a limit is close, or no longer is. */
function limitSaid(raw: string): { id: string; close: boolean } | null {
  if (!raw.includes('"rate_limit_event"')) return null;
  try {
    const line = LimitEvent.safeParse(JSON.parse(raw));
    return line.success ? { id: line.data.rate_limit_info.rateLimitType, close: line.data.rate_limit_info.status !== "allowed" } : null;
  } catch {
    return null;
  }
}

const LEFT_MS = 20_000;
const LOOK_AGAIN_MS = 5 * 60_000;
/** Long enough to find a password. After that the row offers Sign in again. */
const SIGN_IN_MS = 10 * 60_000;
const INSTALL_MS = 10 * 60_000;

export type ClaudeCodeParts = { find: () => Promise<string | null>; ask: typeof ask; spawn: typeof spawn };

export function createClaudeCode({ folder, parts = { find: () => findProgram("claude"), ask, spawn } }: { folder: string; parts?: ClaudeCodeParts }) {
  let file: string | null = null;
  let state: Exclude<ClaudeCodeState, "off"> = "missing";
  let signInUrl: string | null = null;
  let failed: ThisComputer["claudeCode"]["failed"] = null;
  let lookedAt = 0;
  let looking: Promise<void> | null = null;
  let busy: ChildProcess | null = null;
  /** The limits it has said are close, while it answered. */
  const warned = new Set<string>();

  const start = (program: string, args: string[], cwd: string) => {
    const it = command(program, args);
    return parts.spawn(it.file, it.args, { ...it.options, cwd, env: environment(), stdio: ["pipe", "pipe", "pipe"] });
  };

  /** Finds the program and asks it whether it's signed in. */
  const look = (): Promise<void> =>
    (looking ??= (async () => {
      if (busy) return;
      file = await parts.find();
      state = file ? signInState(await parts.ask(file, ["auth", "status"])) : "missing";
      if (state === "ready") failed = null;
      lookedAt = Date.now();
    })().finally(() => (looking = null)));

  /** Runs one of its longer jobs, and looks again once it ends. */
  const run = (child: ChildProcess, during: "signing-in" | "installing", limit: number, heard?: (text: string) => void) => {
    busy = child;
    state = during;
    failed = null;
    const timer = setTimeout(() => child.kill(), limit);
    child.stdout?.on("data", (data: Buffer) => heard?.(data.toString()));
    child.stderr?.on("data", (data: Buffer) => heard?.(data.toString()));
    let ended = false;
    const end = async () => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      busy = null;
      signInUrl = null;
      await look();
      if (during === "signing-in" ? state !== "ready" : state === "missing") failed = during === "signing-in" ? "sign-in" : "install";
    };
    child.once("error", () => void end());
    child.once("close", () => void end());
  };

  return {
    look,
    status: () => ({ state, signInUrl, failed }),
    ready: () => state === "ready",
    /** Where it is, once found. */
    program: () => file,
    /** Looks again now and then, so a sign-in that ended elsewhere shows. */
    refresh: async () => {
      if (Date.now() - lookedAt > LOOK_AGAIN_MS) await look();
    },

    /** Claude Code's own sign-in: it opens the browser, and keeps what comes back to itself. */
    async signIn(): Promise<void> {
      if (busy || !file) return;
      await mkdir(folder, { recursive: true });
      const child = start(file, ["auth", "login"], folder);
      child.stdin?.on("error", () => undefined);
      run(child, "signing-in", SIGN_IN_MS, (text) => {
        signInUrl ??= /https:\/\/(?:claude\.ai|claude\.com|platform\.claude\.com|console\.anthropic\.com)\/[^\s"'\x1b]+/.exec(text)?.[0] ?? null;
      });
    },

    /** Anthropic's own installer, as its page says to run it (code.claude.com/docs/en/setup). */
    async install(): Promise<void> {
      if (busy || file) return;
      await mkdir(folder, { recursive: true });
      const child =
        process.platform === "win32"
          ? start("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "irm https://claude.ai/install.ps1 | iex"], folder)
          : start("/bin/bash", ["-c", "set -o pipefail; curl -fsSL https://claude.ai/install.sh | bash"], folder);
      child.stdin?.end();
      run(child, "installing", INSTALL_MS);
    },

    /**
     * What's left of the plan, as its own /usage shows it. It asks no model anything, so looking uses none of the plan.
     * Anthropic calls the request experimental: if it changes, this fails and the page says so.
     */
    async left(): Promise<Reading> {
      if (!file) throw new Error("not here");
      await mkdir(folder, { recursive: true });
      const child = start(file, ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands", "--no-session-persistence"], folder);
      const timer = setTimeout(() => child.kill(), LEFT_MS);
      child.stderr?.resume();
      child.stdin?.on("error", () => undefined);
      child.on("error", () => undefined);
      const ask = (id: string, request: object) => child.stdin?.write(`${JSON.stringify({ type: "control_request", request_id: id, request })}\n`);
      try {
        ask("start", { subtype: "initialize" });
        ask("left", { subtype: "get_usage", skip_behaviors: true });
        for await (const line of createInterface({ input: child.stdout! })) {
          const answer = answerTo("left", line);
          if (answer) return fromClaude(answer.response, warned);
        }
        throw new Error("no answer");
      } finally {
        clearTimeout(timer);
        child.kill();
      }
    },

    stop: () => void busy?.kill(),

    async stream(alias: string, messages: ChatMessage[], signal: AbortSignal, { quick, mayPay = false }: { quick: boolean; mayPay?: boolean }): Promise<GatewayStream> {
      if (!file) throw new GatewayError("unreachable");
      signal.throwIfAborted();
      const model = quick ? SMALL : claudeModelFor(alias);
      const { system, prompt } = asPrompt(messages);
      await mkdir(folder, { recursive: true });
      // In a file, since other programs can read a command line, and Windows cuts a long one.
      const own = await mkdtemp(join(tmpdir(), "warpcore-chat-"));
      const instructions = join(own, "instructions.md");
      await writeFile(instructions, `${system || "Answer the person."}\n\n${NO_TOOLS_OF_ITS_OWN}`, { mode: 0o600 });
      const child = start(
        file,
        ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--model", model, "--system-prompt-file", instructions, "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands", "--no-session-persistence"],
        folder,
      );
      const stop = () => child.kill();
      signal.addEventListener("abort", stop, { once: true });
      const over = new Promise<void>((resolve) => child.once("close", () => resolve()).once("error", () => resolve())).finally(() => {
        signal.removeEventListener("abort", stop);
        void rm(own, { recursive: true, force: true });
      });
      child.stderr?.resume();
      child.stdin?.on("error", () => undefined);
      child.stdin?.end(prompt);

      const lines = createInterface({ input: child.stdout! })[Symbol.asyncIterator]();
      const next = async () => {
        for (;;) {
          const { done, value } = await lines.next();
          if (done) {
            await over;
            signal.throwIfAborted();
            throw new GatewayError("gateway_error");
          }
          const limit = limitSaid(value);
          if (limit) limit.close ? warned.add(limit.id) : warned.delete(limit.id);
          const read = !mayPay && paysPastPlan(value) ? { failed: true } : readLine(value);
          if (read && "failed" in read) {
            // Most often the sign-in or the plan's limit, also when Claude Code would go on past it at the person's cost. The next look says which; the next provider answers meanwhile.
            lookedAt = 0;
            child.kill();
            throw new GatewayError("gateway_error");
          }
          if (read) return read;
        }
      };
      const first = await next();
      async function* chunks(): AsyncGenerator<GatewayChunk> {
        try {
          for (let read = first; ; read = await next()) {
            if ("text" in read) yield { text: read.text };
            if ("done" in read) {
              yield read.done;
              return;
            }
          }
        } finally {
          child.kill();
        }
      }
      return { model: `${CLAUDE_CODE}/${("model" in first && first.model) || model}`, routing: "primary", chunks: chunks() };
    },
  };
}
export type ClaudeCode = ReturnType<typeof createClaudeCode>;
