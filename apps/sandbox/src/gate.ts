import { type IncomingMessage, type Server, type ServerResponse, createServer, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import type { Duplex } from "node:stream";
import { TLSSocket } from "node:tls";
import type { CertificateAuthority } from "./certs.js";
import type { DownloadSource } from "./limits.js";

/**
 * The one way out of a VM to the sources its user listed. The VM reaches it as an ordinary HTTPS proxy and trusts
 * a certificate made for that VM alone, so every request can be read: a source, a path and a method it allows,
 * the user's key added here and never in the VM, and every request logged.
 */
export type GateLogLine = { sandbox: string; route: "source"; source: string | null; method: string; host: string; path: string; status: number; bytes: number; refused?: string };

export type GateOptions = {
  sandbox: string;
  sources: DownloadSource[];
  authority: CertificateAuthority;
  log: (line: GateLogLine) => void;
  /** Extra certificates to trust upstream. Tests only: a real source is checked against the system's. */
  upstreamCa?: string[];
};

const PASSED = ["accept", "accept-encoding", "accept-language", "content-type", "content-encoding", "git-protocol", "if-none-match", "if-modified-since", "if-range", "range", "user-agent"];
const NOT_RETURNED = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade", "set-cookie"]);
const MAX_BODY = 32 * 1024 * 1024;

type Target = { scheme: "https" | "http"; host: string; port: number; path: string };

const defaultPort = (scheme: "https" | "http") => (scheme === "https" ? 443 : 80);

/** The listed source for this request, the longest matching path first. */
export function sourceFor(sources: DownloadSource[], target: Target): DownloadSource | null {
  let best: DownloadSource | null = null;
  for (const source of sources) {
    if (source.scheme !== target.scheme || source.host !== target.host || (source.port ?? defaultPort(source.scheme)) !== target.port) continue;
    if (!target.path.startsWith(source.pathPrefix)) continue;
    if (!best || source.pathPrefix.length > best.pathPrefix.length) best = source;
  }
  return best;
}

/**
 * Reads only. git's fetch is a POST, but to upload-pack, which sends nothing back to the server but what's wanted.
 * A push starts with a GET asking for receive-pack, so that's refused too, before any key could open it.
 */
export function allowed(method: string, path: string, query = ""): boolean {
  if (/(^|&)service=git-receive-pack(&|$)/.test(query) || /\/git-receive-pack$/.test(path)) return false;
  if (method === "GET" || method === "HEAD") return true;
  return method === "POST" && /\/git-upload-pack$/.test(path);
}

/** Anything that could read as a different path to the source than to this check. */
export function safePath(path: string): boolean {
  return path.startsWith("/") && !path.includes("..") && !/%2e|%2f|%5c/i.test(path) && !path.includes("\\") && !path.includes("//");
}

export function createGate(options: GateOptions): Server {
  const hosts = new Set(options.sources.map((source) => `${source.scheme}://${source.host}:${source.port ?? defaultPort(source.scheme)}`));

  const handle = (incoming: IncomingMessage, outgoing: ServerResponse, target: Target) => {
    const method = incoming.method ?? "";
    let bytes = 0;
    const source = sourceFor(options.sources, target);
    const logged = (status: number, refused?: string) =>
      options.log({ sandbox: options.sandbox, route: "source", source: source?.id ?? null, method, host: target.host, path: target.path.split("?", 1)[0] ?? "", status, bytes, ...(refused ? { refused } : {}) });
    const refuse = (status: number, reason: string) => {
      logged(status, reason);
      incoming.resume();
      if (!outgoing.headersSent) outgoing.writeHead(status, { "content-type": "text/plain", connection: "close" }).end(`Warpcore: ${reason}\n`);
    };

    const path = target.path.split("?", 1)[0] ?? "";
    if (!safePath(path)) return refuse(400, "bad path");
    if (!source) return refuse(403, "not a listed source");
    if (!allowed(method, path, target.path.split("?")[1] ?? "")) return refuse(405, "downloads only");

    const headers: Record<string, string | string[]> = { host: target.port === defaultPort(target.scheme) ? target.host : `${target.host}:${target.port}` };
    for (const name of PASSED) {
      const value = incoming.headers[name];
      if (value !== undefined) headers[name] = value;
    }
    if (source.credential) headers[source.credential.header.toLowerCase()] = source.credential.value;
    const length = incoming.headers["content-length"];
    if (length !== undefined) headers["content-length"] = length;
    if (incoming.headers["transfer-encoding"]) headers["transfer-encoding"] = "chunked";

    const send = target.scheme === "https" ? httpsRequest : httpRequest;
    const onward = send(
      {
        host: target.host,
        port: target.port,
        method,
        path: target.path,
        headers,
        timeout: 300_000,
        // SNI takes a name, never an address.
        ...(target.scheme === "https" ? { ...(isIP(target.host) ? {} : { servername: target.host }), ...(options.upstreamCa ? { ca: options.upstreamCa } : {}) } : {}),
      },
      (answer) => {
        const returned: Record<string, string | string[]> = {};
        for (const [name, value] of Object.entries(answer.headers)) if (value !== undefined && !NOT_RETURNED.has(name)) returned[name] = value;
        outgoing.writeHead(answer.statusCode ?? 502, returned);
        answer.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
        });
        answer.pipe(outgoing);
        answer.on("end", () => logged(answer.statusCode ?? 502));
      },
    );
    let guestGone = false;
    onward.on("timeout", () => onward.destroy(new Error("timed out")));
    onward.on("error", () => {
      if (guestGone) return;
      if (outgoing.headersSent) outgoing.destroy();
      else refuse(502, "the source didn't answer");
    });
    outgoing.on("close", () => {
      if (!outgoing.writableFinished) {
        guestGone = true;
        logged(499);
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
  };

  // Plain http, in the absolute form a proxy is sent: GET http://host/path.
  const gate = createServer((incoming, outgoing) => {
    let url: URL;
    try {
      url = new URL(incoming.url ?? "");
    } catch {
      incoming.resume();
      return outgoing.writeHead(400, { connection: "close" }).end("Warpcore: send requests through this as a proxy\n");
    }
    if (url.protocol !== "http:") {
      incoming.resume();
      return outgoing.writeHead(400, { connection: "close" }).end("Warpcore: use CONNECT for https\n");
    }
    handle(incoming, outgoing, { scheme: "http", host: url.hostname.toLowerCase(), port: Number(url.port || 80), path: `${url.pathname}${url.search}` });
  });

  // https: the tunnel opens only to a listed host, and what comes through it is read with this VM's certificate.
  gate.on("connect", (incoming: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (head.length) socket.unshift(head);
    const match = /^([A-Za-z0-9.-]+):(\d{1,5})$/.exec(incoming.url ?? "");
    const host = match?.[1]?.toLowerCase() ?? "";
    const port = Number(match?.[2] ?? 0);
    const log = (status: number, refused: string) =>
      options.log({ sandbox: options.sandbox, route: "source", source: null, method: "CONNECT", host, path: "", status, bytes: 0, refused });
    if (!match || !hosts.has(`https://${host}:${port}`)) {
      log(403, "not a listed source");
      socket.end("HTTP/1.1 403 Forbidden\r\ncontent-type: text/plain\r\nconnection: close\r\n\r\nWarpcore: not a listed source\n");
      return;
    }
    socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    const tls = new TLSSocket(socket as never, { isServer: true, secureContext: options.authority.contextFor(host), ALPNProtocols: ["http/1.1"] });
    tls.on("error", () => tls.destroy());
    const inner = createServer((request, response) => {
      // The tunnel's host, whatever the request says: a Host header can't move it somewhere else.
      const named = (request.headers.host ?? host).split(":", 1)[0]?.toLowerCase();
      if (named !== host) {
        request.resume();
        return response.writeHead(421, { connection: "close" }).end("Warpcore: that host isn't this tunnel's\n");
      }
      handle(request, response, { scheme: "https", host, port, path: request.url ?? "/" });
    });
    inner.emit("connection", tls);
    socket.on("close", () => inner.close());
  });

  return gate;
}

/** What a VM with a gate is told, so every tool it has goes through it and trusts its certificate. */
export function guestProxyEnv(address: string, port: number, keepDirect: string[]): Record<string, string> {
  const proxy = `http://${address}:${port}`;
  const direct = [...keepDirect, "localhost", "127.0.0.1"].join(",");
  const bundle = "/etc/ssl/certs/ca-certificates.crt";
  return {
    HTTPS_PROXY: proxy,
    HTTP_PROXY: proxy,
    https_proxy: proxy,
    http_proxy: proxy,
    NO_PROXY: direct,
    no_proxy: direct,
    NODE_EXTRA_CA_CERTS: "/usr/local/share/ca-certificates/warpcore.crt",
    SSL_CERT_FILE: bundle,
    REQUESTS_CA_BUNDLE: bundle,
    CURL_CA_BUNDLE: bundle,
    PIP_CERT: bundle,
  };
}
