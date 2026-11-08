import { StringDecoder } from "node:string_decoder";
import type { Duplex } from "node:stream";
import type { SandboxOutput } from "@warpcore/contracts";
import { z } from "zod";

/** Everything from the guest is untrusted, including this channel. */
const FromGuest = z.discriminatedUnion("t", [
  z.object({ t: z.literal("ready") }).strict(),
  z.object({ t: z.literal("out"), id: z.number().int(), s: z.enum(["stdout", "stderr"]), d: z.string() }).strict(),
  z.object({ t: z.literal("exit"), id: z.number().int(), c: z.number().int() }).strict(),
  z.object({ t: z.literal("setup-done") }).strict(),
  z.object({ t: z.literal("setup-failed"), m: z.string().max(2000) }).strict(),
]);

const MAX_LINE = 2 * 1024 * 1024;
const PAUSE_ABOVE = 4 * 1024 * 1024;
const RESUME_BELOW = 1024 * 1024;

type Running = { queue: SandboxOutput[]; wake?: (() => void) | undefined; failure?: Error };

/** One line of JSON each way. `onBroken` hears when the guest stops following the protocol, or the channel closes. */
export class AgentClient {
  readonly ready: Promise<void>;
  private markReady!: () => void;
  private failReady!: (error: Error) => void;
  private readonly running = new Map<number, Running>();
  private nextId = 1;
  private line = "";
  private queuedBytes = 0;
  private closed: Error | null = null;
  private readonly decoder = new StringDecoder("utf8");
  private settingUp: { resolve: () => void; reject: (error: Error) => void } | null = null;

  constructor(
    private readonly stream: Duplex,
    private readonly onBroken: (reason: string) => void,
  ) {
    this.ready = new Promise((resolve, reject) => {
      this.markReady = resolve;
      this.failReady = reject;
    });
    this.ready.catch(() => undefined);
    stream.on("data", (chunk: Buffer) => this.receive(chunk));
    stream.on("close", () => this.close("the guest's channel closed"));
    stream.on("error", () => this.close("the guest's channel failed"));
  }

  private receive(chunk: Buffer): void {
    if (this.closed) return;
    this.line += this.decoder.write(chunk);
    for (let at = this.line.indexOf("\n"); at >= 0; at = this.line.indexOf("\n")) {
      const raw = this.line.slice(0, at);
      this.line = this.line.slice(at + 1);
      if (!this.handle(raw)) return;
    }
    if (this.line.length > MAX_LINE) this.close("the guest sent an oversized message");
  }

  private handle(raw: string): boolean {
    if (raw.length > MAX_LINE) {
      this.close("the guest sent an oversized message");
      return false;
    }
    let parsed;
    try {
      parsed = FromGuest.safeParse(JSON.parse(raw));
    } catch {
      parsed = null;
    }
    if (!parsed?.success) {
      this.close("the guest sent a malformed message");
      return false;
    }
    const message = parsed.data;
    if (message.t === "ready") {
      this.markReady();
      return true;
    }
    if (message.t === "setup-done" || message.t === "setup-failed") {
      const waiting = this.settingUp;
      this.settingUp = null;
      if (message.t === "setup-done") waiting?.resolve();
      else waiting?.reject(new Error(`the guest couldn't be set up: ${message.m}`));
      return true;
    }
    // A stale id is a command that's already been stopped.
    const running = this.running.get(message.id);
    if (!running) return true;
    if (message.t === "out") {
      running.queue.push({ type: message.s, text: message.d });
      this.queuedBytes += message.d.length;
      if (this.queuedBytes > PAUSE_ABOVE) this.stream.pause();
    } else {
      running.queue.push({ type: "exit", code: message.c });
    }
    running.wake?.();
    return true;
  }

  close(reason: string): void {
    if (this.closed) return;
    this.closed = new Error(reason);
    this.failReady(this.closed);
    this.settingUp?.reject(this.closed);
    this.settingUp = null;
    for (const running of this.running.values()) {
      running.failure = this.closed;
      running.wake?.();
    }
    this.stream.destroy();
    this.onBroken(reason);
  }

  private write(message: unknown): void {
    if (!this.closed) this.stream.write(JSON.stringify(message) + "\n");
  }

  /** Run once, before any command: the guest trusts `ca` and every command it runs gets `env`. */
  setup(ca: string, env: Record<string, string>): Promise<void> {
    if (this.closed) return Promise.reject(this.closed);
    if (this.settingUp) return Promise.reject(new Error("already setting up"));
    return new Promise((resolve, reject) => {
      this.settingUp = { resolve, reject };
      this.write({ t: "setup", ca, env });
    });
  }

  /**
   * Written out by hand, because a generator can't be stopped while it waits: a `return()` would queue
   * until the command next printed something, which a quiet one may never do.
   */
  exec(command: string[], options: { env?: Record<string, string>; cwd?: string } = {}): AsyncIterableIterator<SandboxOutput> {
    const id = this.nextId++;
    const running: Running = { queue: [] };
    let started = false;
    let exited = false;
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      for (const left of running.queue) if (left.type !== "exit") this.queuedBytes -= left.text.length;
      this.running.delete(id);
      if (started && !exited) this.write({ t: "kill", id });
      if (this.queuedBytes < RESUME_BELOW && !this.closed) this.stream.resume();
      running.wake?.();
    };

    return {
      [Symbol.asyncIterator]() {
        return this;
      },
      next: async () => {
        if (!started && !finished) {
          started = true;
          if (this.closed) running.failure = this.closed;
          else {
            this.running.set(id, running);
            this.write({ t: "exec", id, cmd: command, env: options.env, cwd: options.cwd });
          }
        }
        for (;;) {
          if (finished) return { done: true, value: undefined };
          const next = running.queue.shift();
          if (next) {
            if (next.type === "exit") {
              exited = true;
              finish();
            } else {
              this.queuedBytes -= next.text.length;
              if (this.queuedBytes < RESUME_BELOW && !this.closed) this.stream.resume();
            }
            return { done: false, value: next };
          }
          if (running.failure) {
            const failure = running.failure;
            finish();
            throw failure;
          }
          await new Promise<void>((resolve) => {
            running.wake = resolve;
          });
          running.wake = undefined;
        }
      },
      return: async () => {
        finish();
        return { done: true, value: undefined };
      },
    };
  }
}
