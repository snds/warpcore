import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { command, environment } from "./programs";

/**
 * One question to GitHub's Copilot CLI, over what its own SDK speaks: JSON-RPC on stdin and stdout, each message with
 * its length in front. Checked against 1.0.129's own schemas (2026-12-26). It takes the instructions whole, keeps
 * nothing afterwards, and gets only the tools named here.
 */
const Message = z.object({ id: z.union([z.number(), z.string()]).nullish(), method: z.string().optional(), params: z.unknown().optional(), result: z.unknown().optional(), error: z.unknown().optional() });
const Heard = z.object({ sessionId: z.string(), event: z.object({ type: z.string(), data: z.record(z.string(), z.unknown()) }) });
const Auth = z.object({ authInfo: z.object({ type: z.string() }).nullish() });
export type CopilotEvent = z.infer<typeof Heard>["event"];

const ANSWER_MS = 20_000;
/** Its own settings, for every start. Nothing the person has set for their own Copilot is read. */
const SETTINGS = { memory: false, includeCoAuthoredBy: false, disableAllHooks: true, sandbox: { enabled: true, allowBypass: false } };
/** Signed in here only by its own sign-in: not a token that's lying around, nor whoever GitHub's `gh` is signed in as. */
const NOT_PASSED = /^(COPILOT_|GH_|GITHUB_)/;

export type CopilotHome = { file: string; folder: string };
export const homeOf = (folder: string) => join(folder, "home");

/** `folder` is Warpcore's own for Copilot, so the person's settings and history stay out of it, and it out of theirs. */
export const copilotEnv = (folder: string, base: Record<string, string | undefined> = environment()): Record<string, string | undefined> => ({
  ...Object.fromEntries(Object.entries(base).filter(([name]) => !NOT_PASSED.test(name))),
  COPILOT_HOME: homeOf(folder),
  COPILOT_CACHE_HOME: join(folder, "cache"),
  COPILOT_AUTO_UPDATE: "false",
  // It would read the person's shell settings again, with the keys that are left out here.
  COPILOT_DISABLE_LOGIN_SHELL_ENV: "1",
  GH_CONFIG_DIR: join(folder, "empty"),
});

export async function prepare(folder: string): Promise<void> {
  await Promise.all([mkdir(homeOf(folder), { recursive: true, mode: 0o700 }), mkdir(join(folder, "empty"), { recursive: true })]);
  const file = join(homeOf(folder), "settings.json");
  const settings = JSON.stringify(SETTINGS);
  // Left alone when it's right: another Copilot may be reading it.
  if ((await readFile(file, "utf8").catch(() => null)) !== settings) await writeFile(file, settings, { mode: 0o600 });
}

export const SERVE = ["--headless", "--stdio", "--no-auto-update", "--log-level", "none"];

/** Starts it for a chat, or to ask about the account. Work in a repo starts it its own way. */
export async function startCopilot({ file, folder }: CopilotHome): Promise<ChildProcess> {
  await prepare(folder);
  const it = command(file, SERVE);
  return spawn(it.file, it.args, { ...it.options, cwd: join(folder, "empty"), env: copilotEnv(folder) as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "pipe"] });
}

export function talk(child: ChildProcess) {
  const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (why: Error) => void }>();
  const heard: CopilotEvent[] = [];
  let wake: (() => void) | null = null;
  let over = false;
  let last = 0;
  let got = Buffer.alloc(0);
  const say = (message: object) => {
    const body = JSON.stringify({ jsonrpc: "2.0", ...message });
    child.stdin?.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
  };
  const end = () => {
    over = true;
    for (const it of waiting.values()) it.reject(new Error("Copilot ended"));
    waiting.clear();
    wake?.();
  };
  const hear = (text: string) => {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return;
    }
    const read = Message.safeParse(json);
    if (!read.success) return;
    const { id, method, params, result, error } = read.data;
    if (method !== undefined) {
      // It may ask for something (a permission, a question). Nothing here is allowed to say yes.
      if (id !== undefined && id !== null) say({ id, error: { code: -32601, message: "Not available here." } });
      const event = method === "session.event" ? Heard.safeParse(params) : null;
      if (event?.success) heard.push(event.data.event);
      wake?.();
      return;
    }
    const it = waiting.get(Number(id));
    waiting.delete(Number(id));
    if (error !== undefined) it?.reject(new Error("Copilot refused"));
    else it?.resolve(result);
  };
  child.stdin?.on("error", () => undefined);
  child.once("error", end);
  child.once("close", end);
  child.stdout!.on("data", (part: Buffer) => {
    got = Buffer.concat([got, part]);
    for (;;) {
      const head = got.indexOf("\r\n\r\n");
      if (head < 0) return;
      const length = Number(/content-length: *(\d+)/i.exec(got.toString("latin1", 0, head))?.[1]);
      const from = head + 4;
      if (Number.isNaN(length)) return void child.kill();
      if (got.length < from + length) return;
      hear(got.toString("utf8", from, from + length));
      got = got.subarray(from + length);
    }
  });
  const call = (method: string, params: object = {}) =>
    new Promise<unknown>((resolve, reject) => {
      if (over) return reject(new Error("Copilot ended"));
      const id = ++last;
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(new Error("Copilot didn't answer"));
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
    /** Whether the person signed in here, through Copilot's own sign-in. */
    signedIn: async () => Auth.parse(await call("account.getCurrentAuth")).authInfo?.type === "user",
    /** What happens next, or null once it has ended. */
    async next(): Promise<CopilotEvent | null> {
      while (heard.length === 0 && !over) await new Promise<void>((resolve) => (wake = resolve));
      return heard.shift() ?? null;
    },
  };
}
export type Copilot = ReturnType<typeof talk>;

export type Question = {
  cwd: string;
  prompt: string;
  /** All it's told (a chat), or what's added to its own instructions (work in a repo). */
  system: { mode: "replace" | "append"; content: string };
  /** None: it can only answer. */
  tools?: string[];
  sandbox?: object;
  /** Where it reaches the person's connected apps and skills, and the tools for it. */
  apps?: { url: string; pass: string; names: string[] };
  /** Another place to ask than GitHub: only for trying the limits, which costs nothing that way. */
  pretend?: string;
};

const SERVER = "warpcore";
/** Everything is said, not left to its defaults: a default can change, and most of them are on. */
const sessionFor = (sessionId: string, { cwd, system, tools = [], sandbox = { enabled: true, allowBypass: false }, apps, pretend }: Question) => ({
  sessionId,
  clientName: "warpcore",
  // GitHub picks the model, which it also bills for less than one that's named.
  model: pretend ? "warpcore/try" : "auto",
  systemMessage: system,
  workingDirectory: cwd,
  enableConfigDiscovery: false,
  tools: { availableTools: [...tools, ...(apps?.names.map((it) => `${SERVER}-${it}`) ?? [])] },
  events: { streaming: true },
  // It asks for nothing, since nobody is there. The sandbox is what holds it, and that applies all the same.
  permissions: { request: false, mode: tools.length ? "allow-all" : "manual", sandbox },
  state: { memory: { enabled: false }, enableCrossSessionStore: false, skipEmbeddingRetrieval: true },
  skills: { enabled: false },
  hooks: { enableHostHooks: false, enableRepositoryHooks: false },
  extensions: { enabled: false },
  mcp: { servers: apps ? { [SERVER]: { type: "http", url: apps.url, headers: { Authorization: `Bearer ${apps.pass}` }, tools: apps.names } } : {} },
  github: { telemetryEnabled: false },
  git: { enableHostGitOperations: false, coauthorEnabled: false },
  // In a repo, the task carries its guide (engines/repo-guide.ts), the same for every engine.
  instructions: { skipCustomInstructions: true },
  ...(pretend && { inference: { providers: [{ name: "warpcore", type: "openai", baseUrl: pretend, apiKey: "none", wireApi: "completions" }], models: [{ id: "try", provider: "warpcore" }] } }),
});

/** Asks, and gives back what clears it away again: Copilot keeps each conversation in a folder until it's told not to. */
export async function askCopilot(copilot: Copilot, folder: string, question: Question): Promise<{ forget: () => Promise<void> }> {
  const sessionId = randomUUID();
  const forget = () => rm(join(homeOf(folder), "session-state", sessionId), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => undefined);
  try {
    if (!question.pretend && !(await copilot.signedIn())) throw new Error("not signed in");
    await copilot.call("session.create", sessionFor(sessionId, question));
    await copilot.call("session.send", { sessionId, prompt: question.prompt });
  } catch (err) {
    await forget();
    throw err;
  }
  return { forget };
}
