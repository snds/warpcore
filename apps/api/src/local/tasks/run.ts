import { type ChildProcess, spawn } from "node:child_process";
import { join } from "node:path";
import type { SandboxOutput } from "@warpcore/contracts";
import { command } from "../models/programs";

export type Running = AsyncIterableIterator<SandboxOutput> & { stop: () => void; done: Promise<void> };

const STOP_MS = 2_000;

/**
 * Starts a program and hands over what it says as it says it, in the shape a VM's commands have. Stopping it stops
 * what it started too: a dev server or a test run would otherwise outlive its task.
 *
 * `through`: for a program that's talked with. It gets the program and the input, and says what comes out instead.
 */
export function start(file: string, args: string[], { cwd, env, input = "", through }: { cwd: string; env: Record<string, string | undefined>; input?: string; through?: (child: ChildProcess, input: string, say: (text: string) => void) => Promise<void> }): Running {
  const it = command(file, args);
  const windows = process.platform === "win32";
  // A group of its own, so the whole group can be stopped at once.
  const child = spawn(it.file, it.args, { ...it.options, cwd, env: env as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "pipe"], detached: !windows });
  const queue: SandboxOutput[] = [];
  let failure: Error | null = null;
  let ended = false;
  let wake: (() => void) | null = null;
  const nudge = () => {
    wake?.();
    wake = null;
  };
  const hear = (type: "stdout" | "stderr") => (text: string) => {
    if (ended) return;
    queue.push({ type, text });
    nudge();
  };
  child.stderr.setEncoding("utf8").on("data", hear("stderr"));
  child.stdin.on("error", () => undefined);
  if (through) void through(child, input, hear("stdout")).catch(() => child.kill());
  else {
    child.stdout.setEncoding("utf8").on("data", hear("stdout"));
    child.stdin.end(input);
  }
  child.once("error", () => {
    failure ??= new Error("the program couldn't be started");
    nudge();
  });
  child.once("close", (code) => {
    if (!ended) queue.push({ type: "exit", code: code ?? -1 });
    ended = true;
    nudge();
  });

  const done = new Promise<void>((resolve) => child.once("close", () => resolve()).once("error", () => resolve()));
  const signal = (how: NodeJS.Signals) => {
    try {
      process.kill(-child.pid!, how);
    } catch {
      // Already gone, with everything it started.
    }
  };
  const stop = () => {
    ended = true;
    if (child.pid !== undefined) {
      if (windows) {
        if (child.exitCode === null) spawn(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" }).on("error", () => child.kill());
      } else {
        // Asked first: Claude Code then stops the commands it runs, which have groups of their own.
        signal("SIGTERM");
        if (child.exitCode === null && child.signalCode === null) {
          const last = setTimeout(() => signal("SIGKILL"), STOP_MS);
          void done.then(() => clearTimeout(last));
        }
      }
    }
    nudge();
  };
  return {
    stop,
    done,
    [Symbol.asyncIterator]() {
      return this;
    },
    async next() {
      for (;;) {
        const part = queue.shift();
        if (part) return { done: false, value: part };
        if (failure) throw failure;
        if (ended) return { done: true, value: undefined };
        await new Promise<void>((resolve) => (wake = resolve));
      }
    },
    async return() {
      queue.length = 0;
      stop();
      return { done: true, value: undefined };
    },
  };
}
