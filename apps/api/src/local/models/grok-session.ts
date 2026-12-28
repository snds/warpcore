import { type ChildProcess, spawn } from "node:child_process";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { z } from "zod";
import { command, environment } from "./programs";

/**
 * How Warpcore starts Grok Build. Checked against 1.0.116 and the guide it brings (2026-12-26). It runs from a folder
 * of Warpcore's own, so the person's own Grok, with its settings, hooks and history, stays out of it.
 */
export type GrokHome = { file: string; folder: string };
export const grokHome = (folder: string) => join(folder, "home");

const OFF = ["agents", "hooks", "mcps", "rules", "skills"].map((it) => `${it} = false`).join("\n");
/** Where work in a repo gets its tools from Warpcore (tasks/commands.ts), and the pass for it. Only that work gets them. */
export const COMMANDS = { url: "WARPCORE_COMMANDS_URL", pass: "WARPCORE_COMMANDS_PASS" };
/** Of all the servers with tools it could be told of, by a repo or by the account, only Warpcore's own. */
export const ONLY_OURS = `allow_managed_mcp_servers_only = true
enable_all_project_mcp_servers = false
[[allowed_mcp_servers]]
server_url = "\${${COMMANDS.url}}"
`;
export const OUR_SERVER = `[managed_mcps]
enabled = false
gateway_tools_enabled = false
[mcp]
max_output_bytes = 60000
[mcp_servers.warpcore]
url = "\${${COMMANDS.url}}"
bearer_token_env_var = "${COMMANDS.pass}"
`;
/** Nothing sent about how it's used, nothing kept or summed up, and nothing read that was set for another agent. */
const SETTINGS = `[cli]
auto_update = false
use_leader = false
[features]
telemetry = false
feedback = false
backend_tools = false
session_recap = false
turn_summary = false
title_refresh = false
codebase_indexing = false
[telemetry]
trace_upload = false
[memory_v2]
enabled = false
[compat.claude]
${OFF}
[compat.cursor]
${OFF}
[compat.codex]
hooks = false
skills = false
${OUR_SERVER}`;
/** Signed in here only by its own sign-in: a key that's lying around would be charged. */
const NOT_PASSED = /^(GROK_|XAI_|CURSOR_)/;

export const grokEnv = (folder: string, base: Record<string, string | undefined> = environment()): Record<string, string | undefined> => ({
  ...Object.fromEntries(Object.entries(base).filter(([name]) => !NOT_PASSED.test(name))),
  GROK_HOME: grokHome(folder),
  GROK_SESSION_SEARCH: "0",
  GROK_DISABLE_AUTOUPDATER: "1",
  NO_COLOR: "1",
});

/** `sandbox`: the limits its work in a repo runs under, which it reads from its own folder. */
export async function prepareGrok(folder: string, sandbox?: string): Promise<void> {
  await Promise.all([mkdir(join(grokHome(folder), "sessions"), { recursive: true, mode: 0o700 }), mkdir(join(folder, "empty"), { recursive: true })]);
  const put = async (name: string, text: string) => {
    const file = join(grokHome(folder), name);
    if ((await readFile(file, "utf8").catch(() => null)) !== text) await writeFile(file, text, { mode: 0o600 });
  };
  await put("config.toml", SETTINGS);
  await put("requirements.toml", ONLY_OURS);
  if (sandbox) await put("sandbox.toml", sandbox);
}

export async function startGrok({ file, folder }: GrokHome, args: string[], cwd = join(folder, "empty"), more: { signal?: AbortSignal } = {}): Promise<ChildProcess> {
  await prepareGrok(folder);
  const it = command(file, args);
  return spawn(it.file, it.args, { ...it.options, ...more, cwd, env: grokEnv(folder) as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "pipe"] });
}

const Answer = z.object({ id: z.number(), result: z.unknown().optional(), error: z.object({ message: z.string() }).optional() });
const ANSWER_MS = 20_000;

/** Asks one thing about the account, over the protocol its maker offers other apps (ACP). It asks no model anything. */
export async function askGrok(it: GrokHome, method: string): Promise<unknown> {
  const child = await startGrok(it, ["agent", "--no-leader", "stdio"]);
  const timer = setTimeout(() => child.kill(), ANSWER_MS);
  child.stderr?.resume();
  child.stdin?.on("error", () => undefined);
  child.on("error", () => undefined);
  const send = (id: number, method: string, params: object) => child.stdin?.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  try {
    send(1, "initialize", { protocolVersion: 1, clientCapabilities: {} });
    for await (const line of createInterface({ input: child.stdout! })) {
      let json: unknown = null;
      try {
        json = JSON.parse(line);
      } catch {
        continue;
      }
      const answer = Answer.safeParse(json);
      if (!answer.success) continue;
      if (answer.data.error) throw new Error(answer.data.error.message);
      if (answer.data.id === 1) send(2, method, {});
      if (answer.data.id === 2) return answer.data.result;
    }
    throw new Error("no answer");
  } finally {
    clearTimeout(timer);
    child.kill();
  }
}

/** It keeps every session it has, filed by the folder it ran in. This drops the ones of that folder. */
export async function forgetSession(folder: string, session: string): Promise<void> {
  const all = join(grokHome(folder), "sessions");
  for (const place of await readdir(all).catch(() => [] as string[])) {
    const its = await readdir(join(all, place)).catch(() => [] as string[]);
    if (its.includes(session)) await rm(join(all, place), { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}
