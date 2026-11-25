import { createConnection, type Socket } from "node:net";
import { type WorkspaceSource, WorkspaceLocked } from "./context";

/**
 * Synapse's service (sy-service), over its local API: newline-delimited JSON-RPC 2.0 on a Unix socket
 * (Mac, Linux) or a named pipe (Windows), open only to the user who runs it. So this reaches it only when
 * Warpcore's API runs as that user on the same machine, or has the socket mounted in.
 *
 * Each request opens a connection, says hello at API version 1, asks, and closes.
 * - `route {request}` → `{ load_set: { matched, load, paths, … }, hints }`, or null with no workspace.
 * - `file {path}` → `{ file: { path, text, … } | null, readonly: string | null, … }`.
 * - Error -32001 means it's locked.
 */

export const SY_API_VERSION = 1;
const LOCKED = -32001;

type RpcAnswer = { id?: unknown; result?: unknown; error?: { code: number; message: string } };

class RpcFailure extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
    this.name = "RpcFailure";
  }
}

/** One connection: requests go out one at a time, as the service answers them, and it closes after. */
async function session<T>(socketPath: string, work: (call: (method: string, params?: unknown) => Promise<unknown>) => Promise<T>): Promise<T> {
  const socket: Socket = createConnection({ path: socketPath });
  socket.setEncoding("utf8");
  let buffer = "";
  let waiting: { resolve: (a: RpcAnswer) => void; reject: (e: Error) => void } | null = null;
  let broken: Error | null = null;
  const fail = (error: Error) => {
    broken = error;
    waiting?.reject(error);
    waiting = null;
  };
  socket.on("data", (chunk: string) => {
    buffer += chunk;
    let at: number;
    while ((at = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, at).trim();
      buffer = buffer.slice(at + 1);
      if (!line || !waiting) continue;
      const done = waiting;
      waiting = null;
      try {
        done.resolve(JSON.parse(line) as RpcAnswer);
      } catch {
        done.reject(new Error("sy-service sent something that isn't JSON"));
      }
    }
  });
  socket.on("error", (error) => fail(error));
  socket.on("close", () => fail(new Error("sy-service closed the connection")));
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("error", reject);
  });

  let next = 1;
  const call = (method: string, params: unknown = {}) =>
    new Promise<RpcAnswer>((resolve, reject) => {
      if (broken) return reject(broken);
      waiting = { resolve, reject };
      socket.write(`${JSON.stringify({ jsonrpc: "2.0", id: next++, method, params })}\n`);
    }).then((answer) => {
      if (answer.error) throw new RpcFailure(answer.error.code, answer.error.message);
      return answer.result;
    });

  try {
    await call("hello", { api: SY_API_VERSION });
    return await work(call);
  } catch (error) {
    if (error instanceof RpcFailure && error.code === LOCKED) throw new WorkspaceLocked(error.message);
    throw error;
  } finally {
    socket.destroy();
  }
}

/** One call on its own connection, for callers other than workspace context (the Linear route). */
export const syCall = (socketPath: string, method: string, params: unknown) => session(socketPath, (call) => call(method, params));

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

export function syServiceSource(socketPath: string): WorkspaceSource {
  return {
    route: (request) =>
      session(socketPath, async (call) => {
        const route = (await call("route", { request })) as { load_set?: { matched?: unknown; paths?: unknown } } | null;
        return { skills: strings(route?.load_set?.matched), paths: strings(route?.load_set?.paths) };
      }),
    read: (path) =>
      session(socketPath, async (call) => {
        const found = (await call("file", { path })) as { file?: { text?: unknown } | null } | null;
        const text = found?.file?.text;
        if (typeof text !== "string") throw new Error("sy-service couldn't open that file");
        return text;
      }),
  };
}
