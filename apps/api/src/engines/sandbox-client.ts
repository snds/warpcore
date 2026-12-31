import { request } from "node:http";
import type { SandboxHandle, SandboxOutput } from "@warpcore/contracts";
import { z } from "zod";
import type { TaskSource } from "../sources/store";

/** Talks to apps/sandbox over the two services' own Docker network. */
export type RemoteSandbox = SandboxHandle & { stop(): Promise<void> };

export type SandboxLimits = { memoryMb?: number; cpus?: number; workDiskGb?: number; deadlineSeconds?: number };

export type SandboxClient = {
  /** The key goes to the manager, which adds it to model calls outside the VM. It doesn't come back. */
  create(input: { repo: { remote: string; baseRef: string } | null; gatewayKey?: string; limits?: SandboxLimits; sources?: TaskSource[]; /** The task whose copy of the repo this is. Where copies are kept, its next run carries on in the same one. */ keep?: string }): Promise<RemoteSandbox>;
  /** Removes every kept copy but these tasks'. A VM keeps none. */
  keepOnly?(tasks: string[]): Promise<void>;
  /** The person changed a file themselves, or the Checker did. A kept copy that can't take the change goes, and is made again from the task's changes. */
  change?(task: string, file: { path: string; before: string; after: string } | { path: string; /** Null when the file isn't as it should be. */ edit: (text: string) => string | null }): Promise<void>;
  /** The folder of a task's kept copy, for the person to work in beside its agent. Made again from its changes when it's gone. Null while it's in use. */
  openCopy?(task: string, work: { repo: { remote: string; baseRef: string } | null; diff: string }): Promise<string | null>;
  /** All the changes in a copy the person opened, when they changed something there since it was last kept. `keep` once they're saved. */
  byHand?(task: string): Promise<{ diff: string; keep: () => Promise<void> } | null>;
};

export class SandboxError extends Error {
  override name = "SandboxError";
  /** `said`: what went wrong, in words for the person. */
  constructor(
    readonly code: "busy" | "invalid" | "unavailable",
    readonly said: string | null = null,
  ) {
    super(code);
  }
}

const Created = z.object({ id: z.string(), workdir: z.string(), gateway: z.object({ baseUrl: z.string(), apiKey: z.string() }) });
const Line = z.union([
  z.object({ type: z.enum(["stdout", "stderr"]), text: z.string() }),
  z.object({ type: z.literal("exit"), code: z.number() }),
  z.object({ type: z.literal("failed"), reason: z.string() }),
]);

/** Fetching a repo and booting can take minutes, for a big repo. */
const CREATE_TIMEOUT_MS = 15 * 60_000;

export function createSandboxClient(config: { url: string; token: string }, fetchFn: typeof fetch = fetch): SandboxClient {
  const headers = { authorization: `Bearer ${config.token}`, "content-type": "application/json" };

  /** Through node:http, not fetch: fetch gives up on a body that's quiet for 5 minutes, which a long build can be. */
  function exec(id: string, command: string[], options: { env?: Record<string, string>; cwd?: string } = {}): AsyncIterableIterator<SandboxOutput> {
    const queue: SandboxOutput[] = [];
    let failure: Error | null = null;
    let ended = false;
    let wake: (() => void) | null = null;
    const nudge = () => {
      wake?.();
      wake = null;
    };
    const url = new URL(`${config.url}/sandboxes/${id}/exec`);
    const body = JSON.stringify({ command, ...options });
    const outgoing = request(url, { method: "POST", headers: { ...headers, "content-length": Buffer.byteLength(body) } }, (answer) => {
      if (answer.statusCode !== 200) {
        failure = new Error(answer.statusCode === 410 || answer.statusCode === 404 ? "the sandbox has stopped" : "the sandbox refused the command");
        answer.resume();
        return nudge();
      }
      let buffered = "";
      answer.setEncoding("utf8");
      answer.on("data", (chunk: string) => {
        buffered += chunk;
        for (let at = buffered.indexOf("\n"); at >= 0; at = buffered.indexOf("\n")) {
          const parsed = Line.safeParse(JSON.parse(buffered.slice(0, at)));
          buffered = buffered.slice(at + 1);
          if (!parsed.success) continue;
          if (parsed.data.type === "failed") failure = new Error(parsed.data.reason);
          else queue.push(parsed.data);
        }
        nudge();
      });
      answer.on("end", () => {
        ended = true;
        nudge();
      });
      answer.on("error", () => {
        if (!ended) failure ??= new Error("lost the connection to the sandbox");
        nudge();
      });
    });
    outgoing.on("error", () => {
      if (!ended) failure ??= new Error("lost the connection to the sandbox");
      nudge();
    });
    outgoing.end(body);

    return {
      [Symbol.asyncIterator]() {
        return this;
      },
      async next() {
        for (;;) {
          const part = queue.shift();
          if (part) return { done: false, value: part };
          if (failure) throw failure;
          if (ended) return { done: true, value: undefined };
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
        }
      },
      // Closing the connection stops the command, and wakes anything waiting on it.
      async return() {
        ended = true;
        outgoing.destroy();
        nudge();
        return { done: true, value: undefined };
      },
    };
  }

  return {
    async create({ keep: _keep, ...input }) {
      let response: Response;
      try {
        response = await fetchFn(`${config.url}/sandboxes`, { method: "POST", headers, body: JSON.stringify(input), signal: AbortSignal.timeout(CREATE_TIMEOUT_MS) });
      } catch {
        throw new SandboxError("unavailable");
      }
      if (response.status === 429) throw new SandboxError("busy");
      if (response.status === 400) throw new SandboxError("invalid");
      if (!response.ok) throw new SandboxError("unavailable");
      const created = Created.parse(await response.json());
      return {
        ...created,
        exec: (command, options) => exec(created.id, command, options),
        async stop() {
          // Already gone is what was wanted.
          await fetchFn(`${config.url}/sandboxes/${created.id}`, { method: "DELETE", headers, signal: AbortSignal.timeout(30_000) }).catch(() => undefined);
        },
      };
    },
  };
}
