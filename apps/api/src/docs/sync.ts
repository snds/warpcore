import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { Hocuspocus } from "@hocuspocus/server";
import type { Identity } from "@warpcore/contracts";
import { WebSocketServer } from "ws";
import * as Y from "yjs";
import { ACCESS_HEADER, type AccessVerifier } from "../access";
import type { DocStore } from "./store";
import { textOf } from "./text";

export const SYNC_PATH = "/api/docs/sync";

/** A doc's edits are small, and a pasted image isn't one yet. Well above any single update. */
const MAX_MESSAGE_BYTES = 16 * 1024 * 1024;
/** Often enough to beat Hocuspocus's own idle limit of 30 seconds, and Cloudflare's of 100. */
const PING_MS = 15_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Context = { identity: Identity };

/** Who's connecting, or `null`. A browser doesn't apply same-origin rules to a WebSocket, so this has to. */
export async function identifyUpgrade(request: Pick<IncomingMessage, "headers">, auth: { verify: AccessVerifier } | { devNoAuth: true }): Promise<Identity | null> {
  const origin = request.headers.origin;
  if (origin) {
    let host: string | null = null;
    try {
      host = new URL(origin).host;
    } catch {
      return null;
    }
    if (host !== request.headers.host) return null;
  }
  if ("devNoAuth" in auth) return { email: "dev@localhost.test", sub: "dev" };
  const token = request.headers[ACCESS_HEADER];
  if (typeof token !== "string") return null;
  try {
    return await auth.verify(token);
  } catch {
    return null;
  }
}

/**
 * Live editing, in the API's process so it shares the Access check and the database, and so agents
 * can reach a doc directly in W3. Restarting the API drops connections for a moment. Browsers hold
 * their edits and resend them on reconnecting, so nothing is lost.
 */
export function createSync(docs: DocStore, auth: { verify: AccessVerifier } | { devNoAuth: true }, opts: { debounce?: number; maxDebounce?: number } = {}) {
  const hocuspocus = new Hocuspocus<Context>({
    quiet: true,
    debounce: opts.debounce ?? 2000,
    maxDebounce: opts.maxDebounce ?? 10_000,

    // One connection can carry several docs, so this runs for each one, not once per connection.
    async onAuthenticate({ context, documentName }) {
      if (!UUID.test(documentName) || !(await docs.owns(context.identity.sub, documentName))) throw new Error("not found");
    },

    async onLoadDocument({ document, documentName }) {
      const state = await docs.loadState(documentName);
      if (state) Y.applyUpdate(document, state);
      return document;
    },

    async onStoreDocument({ document, documentName }) {
      await docs.saveState(documentName, Y.encodeStateAsUpdate(document), textOf(document));
    },
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });

  const refuse = (socket: Duplex) => {
    socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
  };

  const onUpgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(request.url ?? "/", "http://internal");
    if (url.pathname !== SYNC_PATH) {
      socket.destroy();
      return;
    }
    void identifyUpgrade(request, auth).then((identity) => {
      if (!identity) {
        refuse(socket);
        return;
      }
      sockets.handleUpgrade(request, socket, head, (ws) => {
        const headers = new Headers();
        for (const [name, value] of Object.entries(request.headers)) {
          if (typeof value === "string") headers.set(name, value);
        }
        const connection = hocuspocus.handleConnection(ws as never, new Request(`http://internal${url.pathname}`, { headers }), { identity });
        // Hocuspocus's own server wires these up too, but it would mean giving it the upgrade as well.
        ws.on("message", (data: Buffer) => connection.handleMessage(new Uint8Array(data)));
        ws.on("pong", () => connection.touch());
        const pinging = setInterval(() => ws.ping(), PING_MS);
        ws.on("close", (code, reason) => {
          clearInterval(pinging);
          connection.handleClose({ code, reason: reason.toString() });
        });
        ws.on("error", () => ws.terminate());
      });
    });
  };

  return {
    attach: (server: Pick<Server, "on">) => server.on("upgrade", onUpgrade),
    /** A deleted doc stops being edited at once. */
    close: (docId: string) => hocuspocus.closeConnections(docId),
    /** Saves what's waiting, so a restart doesn't rely on browsers resending it, and lets go of every connection. */
    shutDown: () => {
      hocuspocus.flushPendingStores();
      for (const socket of sockets.clients) socket.terminate();
    },
  };
}

export type Sync = ReturnType<typeof createSync>;
