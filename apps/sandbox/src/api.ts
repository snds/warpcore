import { timingSafeEqual } from "node:crypto";
import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { z } from "zod";
import { CreateRequest, ExecRequest } from "./limits.js";
import { SandboxGone, type SandboxManager, TooManySandboxes } from "./manager.js";

const MAX_REQUEST = 4 * 1024 * 1024;

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_REQUEST) throw new SyntaxError("too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function sameToken(given: string | undefined, token: string): boolean {
  const a = Buffer.from(given ?? "");
  const b = Buffer.from(`Bearer ${token}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

const send = (response: ServerResponse, status: number, body: unknown) =>
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));

/** Only Warpcore's API talks to this, over a Docker network of their own. */
export function createApi(manager: Pick<SandboxManager, "create" | "get">, token: string): Server {
  return createServer(async (request, response) => {
    const path = new URL(request.url ?? "/", "http://sandbox").pathname;
    if (path === "/health" && request.method === "GET") return send(response, 200, { ok: true });
    if (!sameToken(request.headers.authorization, token)) return send(response, 401, { error: "unauthorized" });

    try {
      if (path === "/sandboxes" && request.method === "POST") {
        const sandbox = await manager.create(CreateRequest.parse(await readJson(request)));
        // The key that went in doesn't come back.
        return send(response, 201, { id: sandbox.id, workdir: sandbox.workdir, gateway: sandbox.gateway });
      }
      const match = /^\/sandboxes\/([0-9a-f]{16})(\/exec)?$/.exec(path);
      if (!match?.[1]) return send(response, 404, { error: "not found" });
      const sandbox = manager.get(match[1]);
      if (!sandbox) return send(response, 404, { error: "no such sandbox" });

      if (!match[2] && request.method === "DELETE") {
        await sandbox.stop("stopped by the API");
        return send(response, 200, { stopped: true });
      }
      if (match[2] && request.method === "POST") {
        const { command, env, cwd } = ExecRequest.parse(await readJson(request));
        const output = sandbox.exec(command, { ...(env ? { env } : {}), ...(cwd ? { cwd } : {}) })[Symbol.asyncIterator]();
        // Ending the stream stops the command, so a client that goes away doesn't leave it running.
        let gone = false;
        response.once("close", () => {
          gone = true;
          void output.return?.();
        });
        response.writeHead(200, { "content-type": "application/x-ndjson" });
        try {
          for (let next = await output.next(); !next.done && !gone; next = await output.next()) {
            response.write(JSON.stringify(next.value) + "\n");
          }
        } catch (error) {
          response.write(JSON.stringify({ type: "failed", reason: error instanceof Error ? error.message : "failed" }) + "\n");
        }
        return response.end();
      }
      return send(response, 405, { error: "method not allowed" });
    } catch (error) {
      if (response.headersSent) return response.destroy();
      if (error instanceof z.ZodError || error instanceof SyntaxError) return send(response, 400, { error: "bad request" });
      if (error instanceof TooManySandboxes) return send(response, 429, { error: error.message });
      if (error instanceof SandboxGone) return send(response, 410, { error: error.message });
      console.error(JSON.stringify({ event: "request failed", detail: error instanceof Error ? error.message : "unknown" }));
      return send(response, 500, { error: "sandbox failed" });
    }
  });
}
