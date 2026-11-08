import { type IncomingMessage, type Server, type ServerResponse, createServer, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { type NpmPolicy, type Times, npmTarget } from "./npm-policy.js";

/**
 * Everything the guest can reach. A forward proxy can't look inside TLS, so allowing a git host by
 * name would let a hijacked agent push to any repo there. These two routes are plain HTTP on the
 * guest's side, so each request can be checked, and the manager makes the real connection.
 */
export type Route = "npm" | "gateway";
export type Decision = { ok: true } | { ok: false; status: number; reason: string };

// /v1/responses is the Responses API, which Codex speaks. Creating one only: reading or deleting stored ones stays refused.
const MODEL_CALLS = new Set(["POST /v1/messages", "POST /v1/messages/count_tokens", "POST /v1/chat/completions", "POST /v1/responses", "GET /v1/models"]);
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

/** `withheld` lists the versions taken out of package metadata, each with why. */
export type EgressLogLine = { sandbox: string; route: Route; method: string; path: string; status: number; bytes: number; refused?: string; withheld?: string[] };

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
  /** npm only: refuses known malware and versions too new to trust, and hides them from package metadata. */
  policy?: NpmPolicy;
  log: (line: EgressLogLine) => void;
};

export function createEgress(options: EgressOptions): Server {
  const upstream = new URL(options.upstream);
  const request = upstream.protocol === "https:" ? httpsRequest : httpRequest;
  const prefix = upstream.pathname.replace(/\/$/, "");
  const policy = options.route === "npm" ? options.policy : undefined;

  /** A package's publish times, straight from the registry, for a tarball whose metadata wasn't just seen. */
  const lookup = (path: string) =>
    new Promise<Times | null>((resolve, reject) => {
      const onward = request(
        {
          protocol: upstream.protocol,
          hostname: upstream.hostname,
          port: upstream.port,
          method: "GET",
          path: prefix + path,
          headers: { accept: "application/json", "accept-encoding": "identity" },
          timeout: 60_000,
        },
        (answer) => {
          const parts: Buffer[] = [];
          let size = 0;
          answer.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > MAX_REWRITE) onward.destroy(new Error("too large"));
            else parts.push(chunk);
          });
          answer.on("end", () => {
            if (answer.statusCode === 404) return resolve(null);
            if (answer.statusCode !== 200) return reject(new Error(`registry answered ${answer.statusCode}`));
            try {
              resolve((JSON.parse(Buffer.concat(parts).toString("utf8")) as { time?: Times }).time ?? {});
            } catch (error) {
              reject(error as Error);
            }
          });
          answer.on("error", reject);
        },
      );
      onward.on("timeout", () => onward.destroy(new Error("timed out")));
      onward.on("error", reject);
      onward.end();
    });

  return createServer((incoming: IncomingMessage, outgoing: ServerResponse) => {
    const method = incoming.method ?? "";
    const url = incoming.url ?? "";
    const path = url.split("?", 1)[0] ?? "";
    const logged = (status: number, bytes: number, refused?: string, withheld?: string[]) =>
      options.log({ sandbox: options.sandbox, route: options.route, method, path, status, bytes, ...(refused ? { refused } : {}), ...(withheld?.length ? { withheld } : {}) });
    const refuse = (status: number, reason: string) => {
      logged(status, 0, reason);
      incoming.resume();
      if (outgoing.headersSent) outgoing.destroy();
      else outgoing.writeHead(status, { "content-type": "text/plain", connection: "close" }).end(`${reason}\n`);
    };

    const decision = decide(options.route, method, url);
    if (!decision.ok) return refuse(decision.status, decision.reason);

    // With a policy, only whole-package metadata and tarballs: a single version's document carries no publish date.
    const target = policy ? npmTarget(path) : null;
    if (target?.kind === "other") return refuse(403, "not a package");
    if (policy && target?.kind === "tarball") {
      const metadata = `/${target.name.replace("/", "%2f")}`;
      void policy.tarball(target.name, target.version, () => lookup(metadata)).then((check) => (check.ok ? forward() : refuse(check.status, check.reason)));
      return;
    }
    forward();

    function forward(): void {
      const filtering = policy && target?.kind === "packument" && method === "GET" ? { policy, name: target.name } : null;
      const headers: Record<string, string | string[]> = {};
      for (const name of REQUEST_HEADERS[options.route]) {
        const value = incoming.headers[name];
        if (value !== undefined) headers[name] = value;
      }
      // Rewriting needs the plain text. Tarballs are compressed already.
      if (options.links || filtering) headers["accept-encoding"] = "identity";
      if (filtering) {
        // Only the full document has publish times. And no cached copy: what's filtered out changes as versions age.
        headers.accept = "application/json";
        delete headers["if-none-match"];
        delete headers["if-modified-since"];
      }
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
          const json = /json/i.test(String(answer.headers["content-type"] ?? ""));
          const encoded = Boolean(answer.headers["content-encoding"]);
          const checking = Boolean(filtering && status === 200);
          if (checking && (!json || encoded)) {
            answer.resume();
            return refuse(502, "metadata unreadable");
          }
          const rewriting = checking || (links && status === 200 && json && !encoded);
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
          if (checking) {
            delete returned.etag;
            delete returned["last-modified"];
          }
          const held: Buffer[] = [];
          let passing = false;
          let given = false;
          answer.on("data", (chunk: Buffer) => {
            if (given) return;
            bytes += chunk.length;
            if (passing) {
              outgoing.write(chunk);
              return;
            }
            held.push(chunk);
            if (bytes > MAX_REWRITE) {
              // Unchecked metadata never reaches the guest.
              if (checking) {
                given = true;
                held.length = 0;
                answer.resume();
                return refuse(502, "metadata too large to check");
              }
              passing = true;
              outgoing.writeHead(status, returned);
              for (const part of held.splice(0)) outgoing.write(part);
            }
          });
          answer.on("end", () => {
            if (given) return;
            if (passing) {
              outgoing.end();
              return logged(status, bytes);
            }
            let text = Buffer.concat(held).toString("utf8");
            let withheld: string[] = [];
            if (checking && filtering) {
              try {
                const doc = JSON.parse(text) as Parameters<NpmPolicy["filter"]>[1];
                withheld = filtering.policy.filter(filtering.name, doc);
                text = JSON.stringify(doc);
              } catch {
                return refuse(502, "metadata unreadable");
              }
            }
            const body = Buffer.from(links ? text.split(links.from).join(links.to) : text, "utf8");
            outgoing.writeHead(status, { ...returned, "content-length": String(body.length) });
            outgoing.end(body);
            logged(status, bytes, undefined, withheld);
          });
        },
      );
      let clientGone = false;
      const giveUp = () => {
        if (clientGone || outgoing.writableEnded) return;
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
    }
  });
}
