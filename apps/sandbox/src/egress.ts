import { type IncomingMessage, type Server, type ServerResponse, createServer, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

/**
 * Everything the guest can reach. A forward proxy can't look inside TLS, so allowing a git host by
 * name would let a hijacked agent push to any repo there. These two routes are plain HTTP on the
 * guest's side, so each request can be checked, and the manager makes the real connection.
 */
export type Route = "npm" | "gateway";
export type Decision = { ok: true } | { ok: false; status: number; reason: string };

const MODEL_CALLS = new Set(["POST /v1/messages", "POST /v1/messages/count_tokens", "POST /v1/chat/completions", "GET /v1/models"]);
const REQUEST_HEADERS: Record<Route, string[]> = {
  npm: ["accept", "accept-encoding", "if-none-match", "if-modified-since", "user-agent"],
  gateway: ["accept", "content-type", "content-encoding", "anthropic-version", "anthropic-beta", "user-agent"],
};
const NOT_RETURNED = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade", "set-cookie"]);
const MAX_BODY = 32 * 1024 * 1024;
/** Package metadata past this passes through unchanged. The largest packuments are tens of MB. */
const MAX_REWRITE = 64 * 1024 * 1024;

export function decide(route: Route, method: string, url: string): Decision {
  const path = url.split("?", 1)[0] ?? "";
  if (!path.startsWith("/") || path.includes("..") || /%2e/i.test(path) || path.includes("\\") || path.includes("//")) {
    return { ok: false, status: 400, reason: "bad path" };
  }
  if (route === "gateway") {
    return MODEL_CALLS.has(`${method} ${path}`) ? { ok: true } : { ok: false, status: 403, reason: "not a model call" };
  }
  // Downloads only: nothing leaves through a publish or a login.
  if (method !== "GET" && method !== "HEAD") return { ok: false, status: 405, reason: "downloads only" };
  if (path.startsWith("/-/")) return { ok: false, status: 403, reason: "not a package" };
  return { ok: true };
}

export type EgressLogLine = { sandbox: string; route: Route; method: string; path: string; status: number; bytes: number; refused?: string };

export type EgressOptions = {
  route: Route;
  sandbox: string;
  upstream: string;
  /** Added to every request, so the guest never holds it. */
  key?: string;
  /**
   * Rewrites links in JSON answers. Package metadata names each tarball by the registry's own address. npm swaps
   * that for its configured registry, but pnpm, yarn and bun follow it as it is, and the guest can't reach it.
   */
  links?: { from: string; to: string };
  log: (line: EgressLogLine) => void;
};

export function createEgress(options: EgressOptions): Server {
  const upstream = new URL(options.upstream);
  const request = upstream.protocol === "https:" ? httpsRequest : httpRequest;
  const prefix = upstream.pathname.replace(/\/$/, "");

  return createServer((incoming: IncomingMessage, outgoing: ServerResponse) => {
    const method = incoming.method ?? "";
    const url = incoming.url ?? "";
    const path = url.split("?", 1)[0] ?? "";
    const logged = (status: number, bytes: number, refused?: string) =>
      options.log({ sandbox: options.sandbox, route: options.route, method, path, status, bytes, ...(refused ? { refused } : {}) });
    const refuse = (status: number, reason: string) => {
      logged(status, 0, reason);
      incoming.resume();
      outgoing.writeHead(status, { "content-type": "text/plain", connection: "close" }).end(`${reason}\n`);
    };

    const decision = decide(options.route, method, url);
    if (!decision.ok) return refuse(decision.status, decision.reason);

    const headers: Record<string, string | string[]> = {};
    for (const name of REQUEST_HEADERS[options.route]) {
      const value = incoming.headers[name];
      if (value !== undefined) headers[name] = value;
    }
    // Rewriting needs the plain text. Tarballs are compressed already.
    if (options.links) headers["accept-encoding"] = "identity";
    if (options.key) {
      headers.authorization = `Bearer ${options.key}`;
      headers["x-api-key"] = options.key;
    }
    const length = incoming.headers["content-length"];
    if (length !== undefined) headers["content-length"] = length;
    if (incoming.headers["transfer-encoding"]) headers["transfer-encoding"] = "chunked";

    let bytes = 0;
    const onward = request(
      { protocol: upstream.protocol, hostname: upstream.hostname, port: upstream.port, method, path: prefix + url, headers, timeout: 300_000 },
      (answer) => {
        const returned: Record<string, string | string[]> = {};
        for (const [name, value] of Object.entries(answer.headers)) {
          if (value !== undefined && !NOT_RETURNED.has(name)) returned[name] = value;
        }
        const status = answer.statusCode ?? 502;
        const links = options.links;
        const rewriting = links && status === 200 && /json/i.test(String(answer.headers["content-type"] ?? "")) && !answer.headers["content-encoding"];
        if (!rewriting) {
          outgoing.writeHead(status, returned);
          answer.on("data", (chunk: Buffer) => {
            bytes += chunk.length;
          });
          answer.pipe(outgoing);
          answer.on("end", () => logged(status, bytes));
          return;
        }
        delete returned["content-length"];
        const held: Buffer[] = [];
        let passing = false;
        answer.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (passing) {
            outgoing.write(chunk);
            return;
          }
          held.push(chunk);
          if (bytes > MAX_REWRITE) {
            passing = true;
            outgoing.writeHead(status, returned);
            for (const part of held.splice(0)) outgoing.write(part);
          }
        });
        answer.on("end", () => {
          if (!passing) {
            const body = Buffer.from(Buffer.concat(held).toString("utf8").split(links.from).join(links.to), "utf8");
            outgoing.writeHead(status, { ...returned, "content-length": String(body.length) });
            outgoing.end(body);
          } else {
            outgoing.end();
          }
          logged(status, bytes);
        });
      },
    );
    let clientGone = false;
    const giveUp = () => {
      if (clientGone) return;
      if (outgoing.headersSent) outgoing.destroy();
      else refuse(502, "upstream failed");
    };
    onward.on("timeout", () => onward.destroy(new Error("timed out")));
    onward.on("error", giveUp);
    // The guest hanging up, as a cancelled task does, isn't the upstream failing.
    outgoing.on("close", () => {
      if (!outgoing.writableFinished) {
        clientGone = true;
        logged(499, bytes);
      }
      onward.destroy();
    });

    let sent = 0;
    incoming.on("data", (chunk: Buffer) => {
      sent += chunk.length;
      if (sent > MAX_BODY) {
        onward.destroy();
        incoming.destroy();
      }
    });
    incoming.pipe(onward);
  });
}
