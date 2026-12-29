import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { access, mkdir, readdir, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { totalmem } from "node:os";
import { basename, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import type { ThisComputer } from "@warpcore/contracts/this-computer";
import { GatewayError, readStream, toWire, type ChatMessage, type GatewayStream } from "../../gateway";
import { environment } from "./programs";

/**
 * The helper: a small model Warpcore keeps on this computer for its own background jobs (a chat's name, which chats
 * belong together, short summaries). It never answers a chat and never leaves the computer.
 *
 * Both parts are downloaded once, in the background, and checked against the hash written here, so what runs is what was
 * read. Picked and timed on 2026-12-22: a title in 0.3 s and a page's summary in 4.5 s on an M3 Max's processor alone.
 */
export type Part = { url: string; bytes: number; sha256: string };
const LLAMA = "b13368";
const release = (name: string, bytes: number, sha256: string): Part & { name: string } => ({ name, url: `https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA}/${name}`, bytes, sha256 });
/** llama.cpp (MIT). Its project publishes no build for Intel Macs, so those go without. */
const ENGINES: Record<string, Part & { name: string }> = {
  "darwin-arm64": release(`llama-${LLAMA}-bin-macos-arm64.tar.gz`, 17_629_551, "615d610946ca893197d29d6fe4fced29db4a65aafc06c6883617902cdf8b066c"),
  "win32-x64": release(`llama-${LLAMA}-bin-win-vulkan-x64.zip`, 30_696_248, "77549767d85ad0fa04d8c5823394baad7b24ee032e2f444b065c65d51e125a07"),
  "linux-x64": release(`llama-${LLAMA}-bin-ubuntu-x64.tar.gz`, 24_501_903, "20bc773e5520fd593df1cd7f51d9845f4b7e565296fbda940db739727358ba83"),
};
/** Qwen3.5 2B (Apache-2.0), at one commit. */
const MODEL: Part = {
  url: "https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/f6d5376be1edb4d416d56da11e5397a961aca8ae/Qwen3.5-2B-Q4_K_M.gguf",
  bytes: 1_280_835_840,
  sha256: "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223",
};
export const HELPER_NAME = "helper/qwen3.5-2b";

/** Left free on the disk beside the download, so Warpcore never fills it. */
const ROOM = 1024 ** 3;
const RETRY_MS = [15_000, 60_000, 5 * 60_000];
const FULL_RETRY_MS = 10 * 60_000;
/** A download with no word for this long has lost its connection. */
const QUIET_MS = 45_000;
const START_MS = 60_000;
/** What it was measured to hold while it works (2026-12-28), rounded up. */
const MEMORY = 3e9;
/** It holds about 3 GB of memory, so it goes once there's nothing more to do. */
const IDLE_MS = 3 * 60_000;
/** Long enough for any job it's given, and it stops a small model that repeats itself. */
const MOST_TOKENS = 1_000;

/**
 * Holds the engine for this server: it goes when this server lets go of it, or ends in any way at all. Without this a
 * crash would leave 3 GB behind. Background work, so whatever the person is doing goes first.
 */
const KEEPER = `
const { spawn } = require("node:child_process"), os = require("node:os");
try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
const [file, ...args] = process.argv.slice(1);
const it = spawn(file, args, { stdio: "ignore", windowsHide: true });
it.once("error", () => process.exit(1)).once("exit", () => process.exit(1));
process.stdin.on("error", () => {}).on("close", () => it.kill()).resume();
`;

const Odds = z.object({ choices: z.array(z.object({ logprobs: z.object({ content: z.array(z.object({ top_logprobs: z.array(z.object({ token: z.string(), logprob: z.number() })) })).min(1) }) })).min(1) });
/** How much of what it might have said first is yes, against no. */
function surely(answer: z.infer<typeof Odds>): number {
  const first = answer.choices[0]!.logprobs.content[0]!.top_logprobs;
  const of = (word: string) => first.filter((it) => it.token.trim().toLowerCase() === word).reduce((sum, it) => sum + Math.exp(it.logprob), 0);
  const [yes, no] = [of("yes"), of("no")];
  if (yes + no === 0) throw new GatewayError("gateway_error");
  return yes / (yes + no);
}

const there = (file: string) => access(file).then(() => true, () => false);
const sizeOf = (file: string) => stat(file).then((it) => it.size, () => 0);

async function hashOf(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

/** Goes on from where an earlier try stopped, and only becomes `file` once it's whole and is what was published. */
export async function download(part: Part, file: string, { fetchFn, signal, onBytes }: { fetchFn: typeof fetch; signal: AbortSignal; onBytes: (got: number) => void }): Promise<void> {
  const partial = `${file}.part`;
  let got = await sizeOf(partial);
  if (got < part.bytes) {
    const quiet = new AbortController();
    const response = await fetchFn(part.url, { signal: AbortSignal.any([signal, AbortSignal.timeout(6 * 3600_000), quiet.signal]), headers: got ? { range: `bytes=${got}-` } : {} });
    if (!response.ok || !response.body) throw new Error(`the download answered ${response.status}`);
    // The whole file came back instead of the rest of it.
    if (response.status !== 206) got = 0;
    let timer = setTimeout(() => quiet.abort(), QUIET_MS);
    const count = new Transform({
      transform(chunk: Buffer, _, done) {
        clearTimeout(timer);
        timer = setTimeout(() => quiet.abort(), QUIET_MS);
        got += chunk.length;
        onBytes(got);
        done(got > part.bytes ? new Error("the download is too long") : null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), count, createWriteStream(partial, { flags: got ? "a" : "w" }), { signal: AbortSignal.any([signal, quiet.signal]) });
    } finally {
      clearTimeout(timer);
    }
    if (got < part.bytes) throw new Error("the download stopped early");
  }
  if ((await hashOf(partial)) !== part.sha256) {
    await rm(partial, { force: true });
    throw new Error("the download isn't what was published");
  }
  await rename(partial, file);
}

const program = process.platform === "win32" ? "llama-server.exe" : "llama-server";

async function unpack(archive: string, folder: string, signal: AbortSignal) {
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  // Windows' own tar reads zip files too. Run from the archive's folder: some versions read `C:` as another computer.
  const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
  await new Promise<void>((resolve, reject) => execFile(tar, ["-xf", join("..", "engine-archive")], { cwd: folder, windowsHide: true, signal }, (err) => (err ? reject(err) : resolve())));
  await rm(archive, { force: true });
}

/** `work`, or a rejection once `signal` says so. The work itself goes on. */
const within = <T>(work: Promise<T>, signal: AbortSignal) =>
  new Promise<T>((resolve, reject) => {
    const over = () => reject(signal.reason as Error);
    if (signal.aborted) over();
    signal.addEventListener("abort", over, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", over));
  });

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });

type Running = { child: ChildProcess; url: string; key: string };

export type HelperParts = {
  engine: (Part & { name: string }) | null;
  model: Part;
  /** How many bytes this computer has free where `folder` is. */
  free: (folder: string) => Promise<number>;
  spawn: typeof spawn;
};
const usual = (): HelperParts => ({
  engine: ENGINES[`${process.platform}-${process.arch}`] ?? null,
  model: MODEL,
  free: async (folder) => {
    const disk = await statfs(folder);
    return disk.bavail * disk.bsize;
  },
  spawn,
});

export function createHelper({ folder, fetchFn = fetch, parts = usual(), waits = { retry: RETRY_MS, full: FULL_RETRY_MS, idle: IDLE_MS } }: { folder: string; fetchFn?: typeof fetch; parts?: HelperParts; waits?: { retry: number[]; full: number; idle: number } }) {
  const { engine, model } = parts;
  const engineFolder = join(folder, `engine-${LLAMA}`);
  const archive = join(folder, "engine-archive");
  const weights = join(folder, `${model.sha256.slice(0, 16)}.gguf`);
  const size = (engine?.bytes ?? 0) + model.bytes;

  let state: ThisComputer["helper"]["state"] = engine ? "waiting" : "missing";
  let got = 0;
  let short = 0;
  let stopped = false;
  /** Turned off by the person. The mark sits beside its folder, which only holds what was downloaded. */
  let off = false;
  const offMark = `${folder}.off`;
  let getting: Promise<void> | null = null;
  let wake: (() => void) | null = null;
  const over = new AbortController();
  /** Set once this computer's graphics chip turned out not to run it. */
  let processorOnly = false;
  let running: Running | null = null;
  let starting: Promise<Running> | null = null;
  let busy = 0;
  let idle: NodeJS.Timeout | undefined;

  /** The program, wherever the archive keeps it: at the top, or in one folder. */
  const findEngine = async () => {
    for (const file of [join(engineFolder, program), join(engineFolder, `llama-${LLAMA}`, program), join(engineFolder, "build", "bin", program)]) if (await there(file)) return file;
    return null;
  };

  /** A newer Warpcore may bring another model: the old one goes, or it would hold a gigabyte for nothing. */
  const tidy = async () => {
    const keep = [engineFolder, weights].map((it) => basename(it));
    for (const name of await readdir(folder)) if (!keep.includes(name)) await rm(join(folder, name), { recursive: true, force: true });
  };

  const getOnce = async () => {
    await mkdir(folder, { recursive: true });
    const [haveEngine, haveModel] = [await findEngine(), await there(weights)];
    if (haveEngine && haveModel) return;
    const before = haveEngine ? engine!.bytes : 0;
    got = before + (haveEngine ? 0 : await sizeOf(`${archive}.part`)) + (haveModel ? model.bytes : await sizeOf(`${weights}.part`));
    const free = await parts.free(folder);
    short = Math.max(0, size - got + ROOM - free);
    if (short > 0) {
      state = "no-space";
      return;
    }
    state = "getting";
    if (!haveEngine) {
      await download(engine!, archive, { fetchFn, signal: over.signal, onBytes: (it) => (got = it) });
      await unpack(archive, engineFolder, over.signal);
      if (!(await findEngine())) throw new Error("the engine isn't in its archive");
    }
    if (!haveModel) await download(model, weights, { fetchFn, signal: over.signal, onBytes: (it) => (got = engine!.bytes + it) });
  };

  const get = async () => {
    for (let tries = 0; !stopped; tries++) {
      let wait: number;
      try {
        await getOnce();
        if (state !== "no-space") {
          got = size;
          await tidy().catch(() => undefined);
          state = "ready";
          return;
        }
        wait = waits.full;
      } catch (err) {
        if (stopped) return;
        state = "paused";
        console.error("the helper's download stopped:", err instanceof Error ? err.message : "unknown");
        wait = waits.retry[Math.min(tries, waits.retry.length - 1)]!;
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, wait);
        timer.unref();
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      wake = null;
    }
  };

  const end = () => {
    clearTimeout(idle);
    running?.child.stdin?.end();
    running = null;
  };

  const launch = async (): Promise<Running> => {
    const file = await findEngine();
    if (!file) throw new Error("no engine");
    const port = await freePort();
    // Only this server may ask it: other programs on the computer don't have the key.
    const key = randomBytes(24).toString("base64url");
    const args = ["-m", weights, "--host", "127.0.0.1", "--port", String(port), "-c", "8192", "-np", "1", "--reasoning", "off", "--no-ui", "--offline", ...(processorOnly ? ["--device", "none", "-ngl", "0"] : [])];
    const child = parts.spawn(process.execPath, ["-e", KEEPER, file, ...args], { cwd: folder, env: { ...environment(), LLAMA_API_KEY: key }, stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
    child.stdin?.on("error", () => undefined);
    let gone = false;
    child.once("error", () => (gone = true));
    child.once("exit", () => {
      gone = true;
      if (running?.child === child) running = null;
    });
    const url = `http://127.0.0.1:${port}`;
    for (const until = Date.now() + START_MS; Date.now() < until && !gone && !stopped; ) {
      const up = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1_000) }).then((it) => it.ok, () => false);
      if (up) return (running = { child, url, key });
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    child.stdin?.end();
    throw new Error("the helper didn't start");
  };

  const up = async (): Promise<Running> =>
    running ??
    (starting ??= launch()
      .catch((err: unknown) => {
        if (processorOnly || stopped) throw err;
        // Some graphics chips and drivers can't run it. The processor always can.
        processorOnly = true;
        return launch();
      })
      .finally(() => (starting = null)));

  const rest = () => {
    busy -= 1;
    clearTimeout(idle);
    if (busy === 0) (idle = setTimeout(end, waits.idle)).unref();
  };

  return {
    ready: () => state === "ready" && !off,
    status: (): ThisComputer["helper"] => ({ state: off && state !== "missing" ? "off" : state, got, size, short, memory: { takes: MEMORY, of: totalmem() } }),
    /** Gets it, now or after what's already under way. Asked again, it stops waiting for the next try. */
    get(): void {
      if (!engine || stopped || off || state === "ready") return;
      if (wake) wake();
      else getting ??= get().finally(() => (getting = null));
    },
    /** What the person chose the last time. Before the first `get`. */
    async start(): Promise<void> {
      off = await there(offMark);
      this.get();
    },
    /** Off: what it's doing ends, and nothing more is asked of it. A download under way finishes. */
    async turn(on: boolean): Promise<void> {
      off = !on;
      if (on) await rm(offMark, { force: true });
      else {
        await mkdir(folder, { recursive: true });
        await writeFile(offMark, "");
        end();
      }
      this.get();
    },
    stop(): void {
      stopped = true;
      over.abort();
      wake?.();
      end();
    },

    /** `patience`: how long to wait for it to start. It goes on starting after that, for the next job. */
    async stream(messages: ChatMessage[], signal: AbortSignal, patience = 2 * START_MS): Promise<GatewayStream> {
      busy += 1;
      clearTimeout(idle);
      let response: Response;
      try {
        const { url, key } = await within(up(), AbortSignal.any([signal, AbortSignal.timeout(patience)]));
        response = await fetch(`${url}/v1/chat/completions`, {
          method: "POST",
          redirect: "error",
          headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
          signal,
          body: JSON.stringify({ messages: messages.map(toWire), stream: true, stream_options: { include_usage: true }, temperature: 0, max_tokens: MOST_TOKENS }),
        });
        if (!response.ok || !response.body) {
          await response.body?.cancel().catch(() => undefined);
          throw new GatewayError("gateway_error");
        }
      } catch (err) {
        rest();
        if (signal.aborted || err instanceof GatewayError) throw err;
        throw new GatewayError("unreachable");
      }
      const body = response.body;
      async function* chunks() {
        try {
          yield* readStream(body);
        } finally {
          rest();
        }
      }
      return { model: HELPER_NAME, routing: "primary", chunks: chunks() };
    },

    /** How sure it is that the answer to a yes-or-no question is yes, 0 to 1. */
    async yes(messages: ChatMessage[], signal: AbortSignal): Promise<number> {
      busy += 1;
      clearTimeout(idle);
      try {
        const { url, key } = await within(up(), signal);
        const response = await fetch(`${url}/v1/chat/completions`, {
          method: "POST",
          redirect: "error",
          headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
          signal,
          body: JSON.stringify({ messages: messages.map(toWire), temperature: 0, max_tokens: 2, logprobs: true, top_logprobs: 10 }),
        });
        if (!response.ok) throw new GatewayError("gateway_error");
        return surely(Odds.parse(await response.json()));
      } finally {
        rest();
      }
    },
  };
}
export type Helper = ReturnType<typeof createHelper>;

/** For a computer that has none, and for tests. */
export const noHelper = (): Helper => ({
  ready: () => false,
  status: () => ({ state: "missing", got: 0, size: 0, short: 0 }),
  get: () => undefined,
  start: async () => undefined,
  turn: async () => undefined,
  stop: () => undefined,
  stream: () => Promise.reject(new GatewayError("unreachable")),
  yes: () => Promise.reject(new GatewayError("unreachable")),
});
