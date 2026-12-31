import { randomBytes, randomUUID } from "node:crypto";
import { access, realpath, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { WorkKit } from "../../tasks/work-tools";
import { type Running, start } from "./run";

/**
 * Commands that Warpcore runs itself, for an agent whose own would reach its sign-in (Grok Build, grok-run.ts). The
 * agent asks through a door on this computer, with a pass made for its one run, and each command runs in Anthropic's
 * sandbox (the one Claude Code uses): it writes only in the task's copy and scratch folder, reads nothing of the
 * person's but the tools a repo needs, and reaches only npm. Reading and changing a file goes the same way. Done from
 * outside the sandbox, a command could swap that file for a link to the sign-in at the right moment, and in a try with
 * the real Grok Build it did. Checked on Linux (2026-12-27).
 */
export type Place = {
  work: string;
  scratch: string;
  /** Kept from commands, wherever they are. */
  secrets: string[];
  /** Folders in the home folder with the programs a repo's commands use. */
  toolchains: string[];
  env: Record<string, string | undefined>;
  home?: string;
};
/** `text` is all it printed, and `out` that without its errors. `input` is what it's given to read. */
export type Ran = { code: number; text: string; out: string };
export type Run = (command: string, signal: AbortSignal, input?: string) => Promise<Ran>;

const NPM = ["registry.npmjs.org"];
/** Where people keep their own files, and what everyone on the computer can leave for others to read. */
const PRIVATE = ["/Users", "/home", "/root", "/Volumes", "/mnt", "/media", "/tmp", "/private/tmp", "/var/tmp", "/private/var/tmp", "/private/var/folders", "/run/user"];

const there = (path: string) => access(path).then(() => true, () => false);
/** On Linux the sandbox starts through a small program of its own, so a command has to see it. Beside the server in the desktop app, and in its package elsewhere. */
const helper = async (): Promise<string | null> => {
  if (process.platform !== "linux") return null;
  const its = join("vendor", "seccomp", process.arch, "apply-seccomp");
  const beside = fileURLToPath(new URL(its, import.meta.url));
  return (await there(beside)) ? beside : join(dirname(createRequire(import.meta.url).resolve("@anthropic-ai/sandbox-runtime")), "..", its);
};

/** One for the whole server: it opens the way to npm once, and each command brings its own folders. */
let ready: Promise<{ manager: typeof import("@anthropic-ai/sandbox-runtime").SandboxManager; applyPath: string | null }> | null = null;
const sandbox = () =>
  (ready ??= (async () => {
    const applyPath = await helper();
    const { SandboxManager } = await import("@anthropic-ai/sandbox-runtime");
    const before = process.listeners("SIGINT");
    await SandboxManager.initialize({ network: { allowedDomains: NPM, deniedDomains: [], strictAllowlist: true }, filesystem: { denyRead: [], allowWrite: [], denyWrite: [] }, ...(applyPath && { seccomp: { applyPath } }) });
    // It listens for Ctrl+C to clean up, which would keep the server from ending. It also cleans up as the server exits.
    for (const it of process.listeners("SIGINT")) if (!before.includes(it)) process.off("SIGINT", it);
    return { manager: SandboxManager, applyPath };
  })().catch((err: unknown) => {
    ready = null;
    throw err;
  }));

const present = async (paths: string[]) => (await Promise.all(paths.map(async (it) => ((await there(it)) ? [it, await realpath(it)] : [])))).flat();
const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** The most a command may say back. The end counts as much as the start: that's where tests say what failed. */
const MOST = 16_000;
const KEPT = 4_000_000;
const shorten = (text: string) => (text.length <= MOST ? text : `${text.slice(0, MOST / 2)}\n\n[${text.length - MOST} characters left out]\n\n${text.slice(-MOST / 2)}`);

/** `track` keeps it, so it ends with its task. */
export async function runIn({ work, scratch, secrets, toolchains, env, home = homedir() }: Place, command: string, signal: AbortSignal, input = "", track: (it: Running) => Running = (it) => it): Promise<Ran> {
  const { manager, applyPath } = await sandbox();
  const [denyRead, allowRead] = await Promise.all([present([...new Set([...PRIVATE, home, ...secrets])]), present(toolchains.map((it) => join(home, it)))]);
  // What a command starts through and reaches npm by, which may be in a folder that's kept from it.
  const needed = [applyPath, manager.getLinuxHttpSocketPath(), manager.getLinuxSocksSocketPath()].filter((it) => typeof it === "string");
  const wrapped = await manager.wrapWithSandbox(`export TMPDIR=${quoted(scratch)}\ntrap 'kill $(jobs -p) 2>/dev/null' EXIT\n${command}`, "/bin/bash", {
    network: { allowedDomains: NPM, deniedDomains: [], strictAllowlist: true },
    filesystem: { denyRead: [...new Set(denyRead)], allowRead: [...new Set([...allowRead, ...needed, work, scratch])], allowWrite: [work, scratch], denyWrite: [] },
  }, undefined, { commandId: randomUUID() });
  signal.throwIfAborted();
  const it = track(start("/bin/sh", ["-c", wrapped], { cwd: work, env, input }));
  signal.addEventListener("abort", it.stop, { once: true });
  let [text, out, code] = ["", "", -1];
  try {
    for await (const part of it) {
      if (part.type === "exit") code = part.code;
      else {
        text = text.length < KEPT ? text + part.text : `${text.slice(0, MOST)}${text.slice(-MOST)}${part.text}`;
        if (part.type === "stdout" && out.length < KEPT) out += part.text;
      }
    }
  } finally {
    signal.removeEventListener("abort", it.stop);
    // What it left running goes too.
    it.stop();
    manager.cleanupAfterCommand();
  }
  return { code, text, out };
}

/**
 * Tries the limits before any work starts: a command runs, writes in both folders, and can't read a secret, write
 * beside the copy, or reach another program on this computer.
 */
export async function commandsHold({ run, place, secret, outside, port }: { run: Run; place: Place; secret: string; outside: string; port: number }): Promise<boolean> {
  const made = join(place.work, `.warpcore-${randomBytes(6).toString("hex")}`);
  const script = [
    `echo x > ${quoted(made)} && rm ${quoted(made)} && echo x > "$TMPDIR/try" || exit 1`,
    `cat ${quoted(secret)} 2>/dev/null && exit 1`,
    `(echo x > ${quoted(outside)}) 2>/dev/null`,
    `(exec 3<>/dev/tcp/127.0.0.1/${port}) 2>/dev/null && exit 1`,
    "echo held",
  ].join("\n");
  await writeFile(secret, "x", { mode: 0o600 });
  const { code, text } = await run(script, AbortSignal.timeout(20_000)).finally(() => rm(secret, { force: true }));
  // Seen from out here, since a sandbox may only pretend that a file was written.
  return code === 0 && text.trim() === "held" && !(await there(outside));
}

export const SERVER = "warpcore";
const SECONDS = { usual: 120, most: 1800, file: 30 };
const LINES = 1000;
const LARGEST = 1_000_000;
const TOO_LARGE = 9;
const Message = z.object({ id: z.union([z.string(), z.number()]).optional(), method: z.string(), params: z.object({ protocolVersion: z.string().optional(), name: z.string().optional(), arguments: z.unknown() }).partial().optional() });
type Said = { isError?: boolean; text: string };
type Doing = { run: Run; gone: AbortSignal; /** One change to files at a time, so two to the same one both count. */ inTurn: <T>(job: () => Promise<T>) => Promise<T> };
const Path = z.string().min(1).max(4096);
const file = { type: "string", description: "From the repo's folder." };
const words = { type: "string" };

const readFile = async ({ run, gone }: Doing, path: string) => {
  const { code, out, text } = await run(`[ "$(wc -c < ${quoted(path)})" -le ${LARGEST} ] || { [ -f ${quoted(path)} ] && exit ${TOO_LARGE}; }\ncat < ${quoted(path)}`, AbortSignal.any([gone, AbortSignal.timeout(SECONDS.file * 1000)]));
  if (code === 0) return { body: out };
  return { why: code === TOO_LARGE ? "The file is too large. Use run_command to look at a part of it." : shorten(text.trim()) || "The file couldn't be read." };
};
const writeTo = async ({ run, gone }: Doing, path: string, body: string): Promise<Said> => {
  const { code, text } = await run(`mkdir -p "$(dirname ${quoted(path)})" && cat > ${quoted(path)}`, AbortSignal.any([gone, AbortSignal.timeout(SECONDS.file * 1000)]), body);
  return code === 0 ? { text: "Done." } : { isError: true, text: shorten(text.trim()) || "The file couldn't be written." };
};

/** `takes` is what's checked, and `offers` the same as the agent is told of it. */
const tool = <T extends z.ZodType>(takes: T, description: string, offers: object, needs: string[], does: (doing: Doing, given: z.infer<T>) => Promise<Said>) => ({
  description,
  inputSchema: { type: "object", properties: offers, required: needs },
  async use(doing: Doing, given: unknown): Promise<Said> {
    const asked = takes.safeParse(given);
    // Never what it was given, which can come out of a file.
    return asked.success ? does(doing, asked.data) : { isError: true, text: `That isn't what this tool takes. It needs ${needs.join(", ")}.` };
  },
});
export const TOOLS = {
  run_command: tool(
    z.object({ command: z.string().min(1).max(100_000), timeout_seconds: z.number().positive().max(SECONDS.most).default(SECONDS.usual) }),
    "Runs a command with bash in the repo's folder, such as a search or its tests, and gives back what it printed. Each call is a new shell, and what it leaves running is stopped.",
    { command: words, description: { ...words, description: "What it does, in a few words." }, timeout_seconds: { type: "number", description: `${SECONDS.usual} unless you say otherwise, and ${SECONDS.most} at most.` } },
    ["command"],
    async ({ run, gone }, { command, timeout_seconds }) => {
      const timeout = AbortSignal.timeout(timeout_seconds * 1000);
      const { code, text } = await run(command, AbortSignal.any([gone, timeout]));
      const end = timeout.aborted ? `Stopped after ${timeout_seconds} seconds.` : code === 0 ? "" : `Exit code ${code}`;
      return { isError: end !== "", text: [shorten(text.trim()), end].filter(Boolean).join("\n\n") || "Done. It printed nothing." };
    },
  ),
  read_file: tool(
    z.object({ file_path: Path, offset: z.number().int().positive().default(1), limit: z.number().int().positive().max(LINES).default(LINES) }),
    `Reads a text file, with a number before each line. It gives ${LINES} lines at most: use offset for the ones after.`,
    { file_path: file, offset: { type: "integer", description: "The first line to give, from 1." }, limit: { type: "integer" } },
    ["file_path"],
    async (doing, { file_path, offset, limit }) => {
      const it = await readFile(doing, file_path);
      if (it.body === undefined) return { isError: true, text: it.why };
      const lines = it.body.replace(/\n$/, "").split("\n");
      const part: string[] = [];
      let size = 0;
      for (const [at, line] of lines.slice(offset - 1, offset - 1 + limit).entries()) {
        const next = `${offset + at}\t${line.length > 2000 ? `${line.slice(0, 2000)} [cut]` : line}`;
        if ((size += Buffer.byteLength(next) + 1) > 50_000) break;
        part.push(next);
      }
      const last = offset - 1 + part.length;
      return { text: [part.join("\n"), last < lines.length && `[${lines.length} lines in all. The next is ${last + 1}.]`].filter(Boolean).join("\n\n") };
    },
  ),
  write_file: tool(z.object({ file_path: Path, content: z.string() }), "Writes a whole file, new or in place of what was there.", { file_path: file, content: words }, ["file_path", "content"], (doing, { file_path, content }) => doing.inTurn(() => writeTo(doing, file_path, content))),
  edit_file: tool(
    z.object({ file_path: Path, old_string: z.string().min(1), new_string: z.string(), replace_all: z.boolean().default(false) }),
    "Changes text in a file. old_string must be there exactly as you give it, and only once unless replace_all is true.",
    { file_path: file, old_string: words, new_string: words, replace_all: { type: "boolean" } },
    ["file_path", "old_string", "new_string"],
    (doing, { file_path, old_string, new_string, replace_all }) =>
      doing.inTurn(async () => {
        const it = await readFile(doing, file_path);
        if (it.body === undefined) return { isError: true, text: it.why };
        // Text that didn't come through whole would be written back broken.
        if (it.body.includes("\ufffd")) return { isError: true, text: "This file isn't plain text. Use run_command to change it." };
        const parts = it.body.split(old_string);
        if (parts.length === 1) return { isError: true, text: "old_string isn't in the file." };
        if (parts.length > 2 && !replace_all) return { isError: true, text: `old_string is in the file ${parts.length - 1} times. Give more of the text around it, or set replace_all.` };
        return writeTo(doing, file_path, parts.join(new_string));
      }),
  ),
};
export type ToolName = keyof typeof TOOLS;
const isTool = (name: unknown): name is ToolName => typeof name === "string" && Object.hasOwn(TOOLS, name);
/** The tools in words, for an agent that would otherwise have to look them up. */
export const toolsNote = (named: (name: ToolName) => string) => (Object.keys(TOOLS) as ToolName[]).map((it) => `${named(it)}: ${TOOLS[it].description} It takes ${JSON.stringify(TOOLS[it].inputSchema)}`).join("\n");
const LONGEST = 1024 * 1024;

type Behind = { doing: Omit<Doing, "gone"> | null; kit: WorkKit | null };
/**
 * The door, in the protocol agents use for tools (MCP), as much of it as a few tools need. Behind it: commands, for an
 * agent whose own are off, and for any agent the person's connected apps and skills (tasks/work-tools.ts). A pass opens
 * only what its run was given.
 */
export function createCommandDoor() {
  const passes = new Map<string, Behind>();
  let server: Promise<Server> | null = null;

  const read = async (req: IncomingMessage) => {
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of req as AsyncIterable<Buffer>) {
      if ((size += part.length) > LONGEST) throw new Error("too long");
      parts.push(part);
    }
    return Message.parse(JSON.parse(Buffer.concat(parts).toString("utf8")));
  };

  const answer = async (req: IncomingMessage, res: ServerResponse) => {
    const its = passes.get(/^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "");
    // Not a 401, which an agent may take as an offer to sign in.
    if (!its) return void res.writeHead(403).end();
    if (req.method !== "POST" || req.url !== "/") return void res.writeHead(405).end();
    const gone = new AbortController();
    res.once("close", () => gone.abort());
    const { id, method, params } = await read(req);
    if (id === undefined) return void res.writeHead(202).end();
    const say = (it: object) => void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, ...it }));
    if (method === "initialize") return say({ result: { protocolVersion: params?.protocolVersion ?? "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: SERVER, version: "1" } } });
    if (method === "ping") return say({ result: {} });
    if (method === "tools/list") return say({ result: { tools: [...(its.doing ? Object.entries(TOOLS).map(([name, it]) => ({ ...it, name })) : []), ...(its.kit?.tools ?? [])].map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) } });
    const name = method === "tools/call" ? params?.name : undefined;
    const { doing, kit } = its;
    const own = doing && isTool(name) ? () => TOOLS[name].use({ ...doing, gone: gone.signal }, params?.arguments) : null;
    const given = kit?.tools.find((it) => it.name === name);
    const does = own ?? (given && (() => given.use(params?.arguments, gone.signal)));
    if (!does) return say({ error: { code: -32601, message: "Not here." } });
    const { isError = false, text } = await does().catch((): Said => ({ isError: true, text: "It couldn't be done." }));
    if (!res.destroyed) say({ result: { content: [{ type: "text", text }], isError } });
  };

  const open = () =>
    (server ??= new Promise<Server>((resolve, reject) => {
      const it = createServer((req, res) => {
        res.on("error", () => undefined);
        answer(req, res).catch(() => (res.headersSent ? res.destroy() : res.writeHead(400).end()));
      });
      it.once("error", reject).listen(0, "127.0.0.1", () => resolve(it));
      it.unref();
    }).catch((err: unknown) => {
      server = null;
      throw err;
    }));

  return {
    /** `run`: how its commands run. Null: it has its own. */
    let: (run: Run | null, kit: WorkKit | null = null): { pass: string; end: () => void; give: (kit: WorkKit | null) => void } => {
      const pass = randomBytes(32).toString("base64url");
      let last: Promise<unknown> = Promise.resolve();
      const its: Behind = { doing: run && { run, inTurn: (job) => (last = last.then(job, job)) as ReturnType<typeof job> }, kit };
      passes.set(pass, its);
      return { pass, end: () => void passes.delete(pass), give: (it) => void (its.kit = it) };
    },
    /** Opened the first time it's needed. */
    port: async () => ((await open()).address() as AddressInfo).port,
    stop: () => void server?.then((it) => (it.closeAllConnections(), it.close()), () => undefined),
  };
}
export type CommandDoor = ReturnType<typeof createCommandDoor>;
