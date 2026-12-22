import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";
import { connect, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

/** Two processes writing one PGlite folder destroy it, so the folder has one holder at a time. */
function addressOf(folder: string) {
  const name = `warpcore-${createHash("sha256").update(resolve(folder)).digest("hex").slice(0, 16)}`;
  // A Mac cuts a socket's path off at 104 characters, which a data folder can pass.
  return process.platform === "win32" ? `\\\\.\\pipe\\${name}` : join(tmpdir(), `${name}.sock`);
}

const listen = (address: string) =>
  new Promise<Server>((done, failed) => {
    const server = createServer((socket) => socket.destroy());
    server.once("error", failed);
    server.listen(address, () => done(server.unref()));
  });

const answers = (address: string) =>
  new Promise<boolean>((done) => {
    const socket = connect(address, () => {
      socket.destroy();
      done(true);
    });
    socket.once("error", () => done(false));
  });

/**
 * Holds the folder until released or this process ends. A socket rather than a file with a process number: the
 * system drops it with its process, so a crash never leaves the folder locked. Waits a little for a server that is
 * on its way out, as when the app is opened again right after closing.
 */
export async function holdFolder(folder: string, patienceMs = 10_000): Promise<{ release: () => void }> {
  const address = addressOf(folder);
  const until = Date.now() + patienceMs;
  for (;;) {
    try {
      const server = await listen(address);
      return { release: () => void server.close() };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
    }
    if (await answers(address)) {
      if (Date.now() > until) throw new Error("Warpcore is already running on this computer.");
      await wait(200);
    } else {
      // Left behind by a process that is gone.
      await rm(address, { force: true });
    }
  }
}
