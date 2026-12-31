import { spawn, type ChildProcess } from "node:child_process";
import { access, mkdir, mkdtemp, rm, statfs, writeFile } from "node:fs/promises";
import { request, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CodeEditor } from "@warpcore/contracts/this-computer";
import { download, type Part } from "../models/helper";
import { environment } from "../models/programs";
import { openEditorDoor } from "./door";
import type { Look } from "./look";
import { build, UNPACKED, unpack, VERSION } from "./program";

/** Left free on the disk, so Warpcore never fills it. */
const ROOM = 1024 ** 3;
const START_MS = 30_000;
/** With no window on it for this long, it closes and gives its memory back. The next one opens it again. */
const IDLE_SECONDS = 30 * 60;

/**
 * Holds the editor for this server: it goes when this server lets go of it, or ends in any way at all. The editor
 * starts programs of its own, which can outlive it, so they share a group and what's left of it is ended too.
 */
const KEEPER = `
const { spawn } = require("node:child_process");
const [file, ...args] = process.argv.slice(1);
const it = spawn(file, args, { stdio: "ignore", detached: true });
const all = (signal) => { try { process.kill(-it.pid, signal); return true; } catch { return false; } };
let over = false;
const end = () => {
  if (over) return;
  over = true;
  const until = Date.now() + 5000;
  if (!it.pid || !all("SIGTERM")) process.exit(1);
  setInterval(() => { if (!all(0)) process.exit(1); if (Date.now() > until) all("SIGKILL"); }, 50);
};
it.once("error", end).once("exit", end);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, end);
process.stdin.on("error", () => {}).on("close", end).resume();
`;

export type EditorParts = { part: Part | null; free: (folder: string) => Promise<number> };
const usual = (): EditorParts => ({
  part: build(),
  free: async (folder) => {
    const disk = await statfs(folder);
    return disk.bavail * disk.bsize;
  },
});
const there = (file: string) => access(file).then(() => true, () => false);
const answers = (socketPath: string) =>
  new Promise<boolean>((done) => {
    const asked = request({ socketPath, path: "/healthz", timeout: 1_000 }, (it) => {
      it.resume();
      done(it.statusCode === 200);
    });
    asked.on("error", () => done(false)).on("timeout", () => asked.destroy()).end();
  });

/**
 * VS Code on this computer, for code mode. It's downloaded the first time the person asks for it, runs as long as
 * there's a window on it, and keeps its settings and extensions apart from any VS Code the person has.
 */
export function createEditor({ folder, key, appOrigin, look, copies = null, fetchFn = fetch, parts = usual() }: { folder: string; key: string; appOrigin: string; look: Look; /** Where the copies agents work in are. */ copies?: string | null; fetchFn?: typeof fetch; parts?: EditorParts }) {
  const program = join(folder, "program");
  const file = join(program, VERSION, "bin", "code-server");
  const over = new AbortController();
  let state: CodeEditor["state"] = parts.part ? "absent" : "missing";
  let got = 0;
  let short = 0;
  let getting: Promise<void> | null = null;
  let running: { child: ChildProcess; socket: string } | null = null;
  let starting: Promise<void> | null = null;
  let door: Promise<{ origin: string; server: Server }> | null = null;

  const check = async () => {
    if (state === "absent" && (await there(file))) state = "ready";
  };
  const get = async (part: Part) => {
    await mkdir(program, { recursive: true });
    short = Math.max(0, part.bytes + UNPACKED + ROOM - (await parts.free(folder)));
    if (short > 0) return void (state = "no-space");
    state = "getting";
    const archive = join(program, "download.tgz");
    await download(part, archive, { fetchFn, signal: over.signal, onBytes: (it) => (got = it) });
    await unpack(program, archive, over.signal);
    if (!(await there(file))) throw new Error("the editor isn't in its archive");
    state = "ready";
  };

  const launch = async () => {
    // A Mac cuts a socket's path off at 104 characters, so it isn't in Warpcore's own folder. Only this person can open the folder it's in.
    const place = await mkdtemp(join(tmpdir(), "warpcore-editor-"));
    const socket = join(place, "it.sock");
    const [data, extensions, config] = [join(folder, "data"), join(folder, "extensions"), join(folder, "config.yaml")];
    await Promise.all([mkdir(data, { recursive: true }), mkdir(extensions, { recursive: true }), writeFile(config, "auth: none\n", { mode: 0o600 }), look.addTo(join(program, VERSION))]);
    const args = ["--auth", "none", "--socket", socket, "--socket-mode", "600", "--config", config, "--user-data-dir", data, "--extensions-dir", extensions, "--app-name", "Warpcore", "--idle-timeout-seconds", String(IDLE_SECONDS)];
    // Its own door to other ports on this computer stays shut.
    const without = ["--disable-telemetry", "--disable-update-check", "--disable-proxy", "--disable-getting-started-override"];
    const { PORT: _port, PASSWORD: _password, HASHED_PASSWORD: _hashed, ...env } = environment();
    const child = spawn(process.execPath, ["-e", KEEPER, file, ...args, ...without], { cwd: folder, env, stdio: ["pipe", "ignore", "ignore"] });
    child.stdin?.on("error", () => undefined);
    let gone = false;
    const ended = () => {
      gone = true;
      if (running?.child === child) running = null;
      void rm(place, { recursive: true, force: true }).catch(() => undefined);
    };
    child.once("error", ended).once("exit", ended);
    for (const until = Date.now() + START_MS; Date.now() < until && !gone && !over.signal.aborted; ) {
      if (await answers(socket)) return void (running = { child, socket });
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    child.stdin?.end();
    throw new Error("the editor didn't start");
  };

  return {
    async status(): Promise<CodeEditor> {
      await check();
      return { state, got, size: parts.part?.bytes ?? 0, short };
    },
    /** Downloads it, if it isn't here. Asked again after it stopped, it goes on from there. */
    async get(): Promise<CodeEditor> {
      await check();
      const { part } = parts;
      if (part && state !== "ready" && !getting && !over.signal.aborted) {
        const work = get(part)
          .catch((err: unknown) => {
            state = "paused";
            console.error("the editor's download stopped:", err instanceof Error ? err.message : "unknown");
          })
          .finally(() => (getting = null));
        getting = work;
        // Long enough to say there's no room. The download itself goes on.
        await Promise.race([work, new Promise((resolve) => setTimeout(resolve, 200))]);
      }
      return this.status();
    },
    /** The address of a window on this folder, in the app's light or dark. Null: it isn't downloaded. */
    async open(dir: string, dark = false): Promise<string | null> {
      await check();
      if (state !== "ready") return null;
      if (!running) await (starting ??= launch().finally(() => (starting = null)));
      const { origin } = await (door ??= openEditorDoor({ key, appOrigin, look, copies, socket: () => running?.socket ?? null }));
      return `${origin}/?${new URLSearchParams({ folder: dir, look: dark ? "dark" : "light" })}`;
    },
    /** Its program, once it's downloaded. */
    async program(): Promise<string | null> {
      await check();
      return state === "ready" ? file : null;
    },
    /** Whether it's running, so a window could be on it. */
    get active(): boolean {
      return running !== null || starting !== null;
    },
    stop(): void {
      over.abort();
      running?.child.stdin?.end();
      running = null;
      void door?.then(({ server }) => {
        server.closeAllConnections();
        server.close();
      });
    },
  };
}
export type Editor = ReturnType<typeof createEditor>;
