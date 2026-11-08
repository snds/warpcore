import { type IncomingMessage, type Server, createServer, request } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import type { AddressInfo } from "node:net";
import { connect as tlsConnect } from "node:tls";
import { afterEach, describe, expect, it } from "vitest";
import { CertificateAuthority } from "./certs.js";
import { type GateLogLine, allowed, createGate, guestProxyEnv, safePath, sourceFor } from "./gate.js";
import { DownloadSource } from "./limits.js";

// Made once: RSA keys take a moment.
const vmAuthority = new CertificateAuthority("test-vm");
const upstreamAuthority = new CertificateAuthority("test-upstream");
const HOST = "127.0.0.1";

type Seen = { method: string; url: string; headers: IncomingMessage["headers"]; body: string };

describe("the gate", () => {
  const servers: Server[] = [];
  afterEach(() => {
    for (const server of servers.splice(0)) {
      server.closeAllConnections();
      server.close();
    }
  });
  const listen = (server: Server) =>
    new Promise<number>((resolve) => {
      servers.push(server);
      server.listen(0, HOST, () => resolve((server.address() as AddressInfo).port));
    });

  /** A real https source, with its own certificate, that records what reached it. */
  async function upstream(answer = "tarball-bytes") {
    const seen: Seen[] = [];
    const server = createHttpsServer(upstreamAuthority.credentialsFor(HOST), (incoming, outgoing) => {
      let body = "";
      incoming.on("data", (chunk) => (body += chunk));
      incoming.on("end", () => {
        seen.push({ method: incoming.method ?? "", url: incoming.url ?? "", headers: incoming.headers, body });
        outgoing.writeHead(200, { "content-type": "application/octet-stream", "set-cookie": "s=1", "x-kept": "yes" }).end(answer);
      });
    });
    return { port: await listen(server), seen };
  }

  async function gateFor(sources: DownloadSource[], trustUpstream = true) {
    const lines: GateLogLine[] = [];
    const gate = createGate({ sandbox: "s1", sources, authority: vmAuthority, log: (line) => lines.push(line), ...(trustUpstream ? { upstreamCa: [upstreamAuthority.certPem] } : {}) });
    return { port: await listen(gate), lines };
  }

  const source = (port: number, fields: Partial<DownloadSource> = {}): DownloadSource => ({ id: "src", scheme: "https", host: HOST, port, pathPrefix: "/", ...fields });

  /** What the guest does: CONNECT through the gate, then TLS trusting only the VM's certificate. */
  function viaGate(gatePort: number, target: string, path: string, init: { method?: string; headers?: Record<string, string>; body?: string; trust?: string } = {}) {
    return new Promise<{ status: number; body: string; headers: IncomingMessage["headers"]; issuer?: string }>((resolve, reject) => {
      const tunnel = request({ host: HOST, port: gatePort, method: "CONNECT", path: target });
      tunnel.on("error", reject);
      tunnel.on("connect", (answer, socket) => {
        if (answer.statusCode !== 200) {
          let text = "";
          socket.on("data", (chunk) => (text += chunk));
          socket.on("end", () => resolve({ status: answer.statusCode ?? 0, body: text, headers: answer.headers }));
          socket.on("close", () => resolve({ status: answer.statusCode ?? 0, body: text, headers: answer.headers }));
          return;
        }
        const tls = tlsConnect({ socket, host: target.split(":")[0] ?? "", ca: init.trust ?? vmAuthority.certPem }, () => {
          const issuer = String(tls.getPeerCertificate().issuer.CN);
          const call = request({ createConnection: () => tls, path, method: init.method ?? "GET", headers: { host: target.split(":")[0] ?? "", ...init.headers } }, (response) => {
            let body = "";
            response.on("data", (chunk) => (body += chunk));
            response.on("end", () => resolve({ status: response.statusCode ?? 0, body, headers: response.headers, issuer }));
          });
          call.on("error", reject);
          call.end(init.body);
        });
        tls.on("error", reject);
      });
      tunnel.end();
    });
  }

  it("lets a listed source through, adds the key outside the VM, and logs it without the key", async () => {
    const up = await upstream();
    const { port, lines } = await gateFor([source(up.port, { pathPrefix: "/snds/", credential: { header: "Authorization", value: "Bearer real-secret" } })]);
    const answer = await viaGate(port, `${HOST}:${up.port}`, "/snds/dsa/tar.gz/abc", { headers: { authorization: "Bearer from-the-vm", cookie: "c=1", "x-secret": "1" } });
    expect(answer).toMatchObject({ status: 200, body: "tarball-bytes" });
    expect(answer.issuer).toBe("Warpcore sandbox test-vm");
    expect(answer.headers["set-cookie"]).toBeUndefined();
    expect(answer.headers["x-kept"]).toBe("yes");
    expect(up.seen[0]?.headers.authorization).toBe("Bearer real-secret");
    expect(up.seen[0]?.headers.cookie).toBeUndefined();
    expect(up.seen[0]?.headers["x-secret"]).toBeUndefined();
    expect(lines.at(-1)).toMatchObject({ source: "src", method: "GET", path: "/snds/dsa/tar.gz/abc", status: 200, bytes: 13 });
    expect(JSON.stringify(lines)).not.toContain("real-secret");
  });

  it("refuses a path outside the source, before reaching it", async () => {
    const up = await upstream();
    const { port, lines } = await gateFor([source(up.port, { pathPrefix: "/snds/" })]);
    expect((await viaGate(port, `${HOST}:${up.port}`, "/someone-else/repo")).status).toBe(403);
    expect(up.seen).toHaveLength(0);
    expect(lines.at(-1)).toMatchObject({ status: 403, refused: "not a listed source" });
  });

  it("refuses uploads, but lets git fetch", async () => {
    const up = await upstream();
    const { port } = await gateFor([source(up.port)]);
    expect((await viaGate(port, `${HOST}:${up.port}`, "/a/b.git/git-receive-pack", { method: "POST", body: "push" })).status).toBe(405);
    expect((await viaGate(port, `${HOST}:${up.port}`, "/a/b", { method: "PUT", body: "x" })).status).toBe(405);
    expect((await viaGate(port, `${HOST}:${up.port}`, "/a/b.git/info/refs?service=git-receive-pack")).status).toBe(405);
    expect(up.seen).toHaveLength(0);
    const fetch = await viaGate(port, `${HOST}:${up.port}`, "/a/b.git/git-upload-pack", { method: "POST", body: "want abc", headers: { "content-type": "application/x-git-upload-pack-request" } });
    expect(fetch.status).toBe(200);
    expect(up.seen[0]).toMatchObject({ method: "POST", body: "want abc" });
  });

  it("won't open a tunnel to a host that isn't listed", async () => {
    const up = await upstream();
    const { port, lines } = await gateFor([source(up.port)]);
    expect((await viaGate(port, `example.com:443`, "/")).status).toBe(403);
    expect((await viaGate(port, `${HOST}:${up.port + 1}`, "/")).status).toBe(403);
    expect(lines.filter((line) => line.method === "CONNECT")).toHaveLength(2);
  });

  it("keeps a request to its tunnel's host, whatever its Host header says", async () => {
    const up = await upstream();
    const { port } = await gateFor([source(up.port)]);
    expect((await viaGate(port, `${HOST}:${up.port}`, "/x", { headers: { host: "evil.example" } })).status).toBe(421);
    expect(up.seen).toHaveLength(0);
  });

  it("refuses a path that could read differently upstream", async () => {
    const up = await upstream();
    const { port } = await gateFor([source(up.port, { pathPrefix: "/snds/" })]);
    for (const path of ["/snds/../other/x", "/snds/%2e%2e/other", "/snds%2fx", "/snds//x"]) {
      expect((await viaGate(port, `${HOST}:${up.port}`, path)).status, path).toBe(400);
    }
    expect(up.seen).toHaveLength(0);
  });

  it("checks the source's own certificate", async () => {
    const up = await upstream();
    const { port, lines } = await gateFor([source(up.port)], false);
    expect((await viaGate(port, `${HOST}:${up.port}`, "/x")).status).toBe(502);
    expect(up.seen).toHaveLength(0);
    expect(lines.at(-1)).toMatchObject({ status: 502 });
  });

  it("is only trusted by a VM that trusts its own certificate", async () => {
    const up = await upstream();
    const { port } = await gateFor([source(up.port)]);
    await expect(viaGate(port, `${HOST}:${up.port}`, "/x", { trust: upstreamAuthority.certPem })).rejects.toThrow();
  });

  it("passes plain http to a listed http source, and nothing else", async () => {
    const seen: string[] = [];
    const plain = await listen(createServer((incoming, outgoing) => (seen.push(incoming.url ?? ""), outgoing.end("ok"))));
    const { port } = await gateFor([source(plain, { scheme: "http", pathPrefix: "/pub/" })]);
    const get = (url: string) =>
      new Promise<number>((resolve, reject) => {
        const call = request({ host: HOST, port, path: url, headers: { host: HOST } }, (answer) => (answer.resume(), resolve(answer.statusCode ?? 0)));
        call.on("error", reject);
        call.end();
      });
    expect(await get(`http://${HOST}:${plain}/pub/a.tgz`)).toBe(200);
    expect(await get(`http://${HOST}:${plain}/private/a`)).toBe(403);
    expect(await get(`/pub/a.tgz`)).toBe(400);
    expect(seen).toEqual(["/pub/a.tgz"]);
  });
});

describe("sources", () => {
  it("are matched by scheme, host, port and the longest path", () => {
    const sources = [
      { id: "all", scheme: "https" as const, host: "git.example.com", pathPrefix: "/" },
      { id: "team", scheme: "https" as const, host: "git.example.com", pathPrefix: "/team/" },
    ];
    expect(sourceFor(sources, { scheme: "https", host: "git.example.com", port: 443, path: "/team/x" })?.id).toBe("team");
    expect(sourceFor(sources, { scheme: "https", host: "git.example.com", port: 443, path: "/other" })?.id).toBe("all");
    expect(sourceFor(sources, { scheme: "http", host: "git.example.com", port: 80, path: "/team/x" })).toBeNull();
    expect(sourceFor(sources, { scheme: "https", host: "git.example.com", port: 8443, path: "/team/x" })).toBeNull();
  });

  it("allow reading only", () => {
    expect(allowed("GET", "/a")).toBe(true);
    expect(allowed("HEAD", "/a")).toBe(true);
    expect(allowed("POST", "/a.git/git-upload-pack")).toBe(true);
    expect(allowed("POST", "/a.git/git-receive-pack")).toBe(false);
    expect(allowed("GET", "/a.git/info/refs", "service=git-receive-pack")).toBe(false);
    expect(allowed("GET", "/a.git/info/refs", "service=git-upload-pack")).toBe(true);
    expect(allowed("DELETE", "/a")).toBe(false);
    expect(safePath("/a/b")).toBe(true);
    expect(safePath("/a/%2E%2E/b")).toBe(false);
  });

  it("can't name this machine, send a key over http, or climb out of their path", () => {
    expect(DownloadSource.parse({ id: "a", host: "Codeload.GitHub.com", pathPrefix: "/snds/" }).host).toBe("codeload.github.com");
    for (const host of ["localhost", "gateway", "127.0.0.1", "169.254.169.254", "api.localhost"]) {
      expect(DownloadSource.safeParse({ id: "a", host }).success, host).toBe(false);
    }
    expect(DownloadSource.safeParse({ id: "a", host: "git.home.lan", scheme: "http", credential: { header: "Authorization", value: "x" } }).success).toBe(false);
    expect(DownloadSource.safeParse({ id: "a", host: "git.home.lan", pathPrefix: "/a/../b" }).success).toBe(false);
    expect(DownloadSource.safeParse({ id: "a", host: "git.home.lan", credential: { header: "Bad Header", value: "x" } }).success).toBe(false);
  });

  it("tell the guest to use the gate, and to go straight to the mirror and the model", () => {
    const env = guestProxyEnv("10.0.2.102", 3128, ["10.0.2.100", "10.0.2.101"]);
    expect(env.HTTPS_PROXY).toBe("http://10.0.2.102:3128");
    expect(env.no_proxy).toBe("10.0.2.100,10.0.2.101,localhost,127.0.0.1");
    expect(env.NODE_EXTRA_CA_CERTS).toBe("/usr/local/share/ca-certificates/warpcore.crt");
  });
});
