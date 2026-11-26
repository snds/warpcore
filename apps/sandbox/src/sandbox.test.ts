import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { type Server, createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Duplex, PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MalwareIndex } from "./advisories.js";
import { AgentClient } from "./agent.js";
import { createApi } from "./api.js";
import { type EgressLogLine, createEgress, decide } from "./egress.js";
import { CreateRequest, Limits } from "./limits.js";
import { type Platform, SandboxManager, TooManySandboxes } from "./manager.js";
import { NpmPolicy } from "./npm-policy.js";
import { QEMU_LOCKDOWN, qemuArgs } from "./qemu.js";
import { buildWorkDisk, gitEnvironment } from "./repo.js";

const IMAGE = { kernel: "/g/vmlinuz", initrd: "/g/initramfs", rootDisk: "/g/guest.qcow2" };

/** Two ends of a pipe: what the host writes, the fake guest reads, and the other way round. */
function channel(): { host: Duplex; guest: PassThrough; fromHost: string[] } {
  const guest = new PassThrough();
  const fromHost: string[] = [];
  const host = new Duplex({
    read() {},
    write(chunk, _encoding, done) {
      fromHost.push(String(chunk));
      done();
    },
  });
  guest.on("data", (chunk) => host.push(chunk));
  return { host, guest, fromHost };
}
const say = (guest: PassThrough, message: unknown) => guest.write(JSON.stringify(message) + "\n");

describe("qemuArgs", () => {
  const args = (models: boolean) => qemuArgs({ dir: "/s/abc", image: IMAGE, limits: Limits.parse({}), models }).join(" ");

  it("locks QEMU down and restricts its network", () => {
    expect(args(false)).toContain(`-sandbox ${QEMU_LOCKDOWN}`);
    expect(args(false)).toContain("restrict=on");
    expect(args(false)).toContain("-nodefaults");
  });

  it("offers no route to a model without one being asked for", () => {
    expect(args(false)).not.toContain("gateway.sock");
    expect(args(true)).toContain("guestfwd=tcp:10.0.2.101:4000-cmd:socat - UNIX-CONNECT:");
  });

  it("gives the guest no way onto the host's network or files", () => {
    for (const word of ["hostfwd", "tap", "bridge", "9p", "virtfs", "vhost", "smb="]) expect(args(true)).not.toContain(word);
  });

  it("applies the limits", () => {
    const line = qemuArgs({ dir: "/s/abc", image: IMAGE, limits: Limits.parse({ memoryMb: 512, cpus: 3 }), models: false }).join(" ");
    expect(line).toContain("-m 512");
    expect(line).toContain("-smp 3");
  });
});

describe("decide", () => {
  it("allows downloads from the npm mirror, and nothing else", () => {
    expect(decide("npm", "GET", "/express").ok).toBe(true);
    expect(decide("npm", "HEAD", "/@types%2fnode").ok).toBe(true);
    expect(decide("npm", "GET", "/express/-/express-5.0.0.tgz").ok).toBe(true);
    expect(decide("npm", "PUT", "/express")).toMatchObject({ ok: false, status: 405 });
    expect(decide("npm", "POST", "/-/npm/v1/security/advisories/bulk")).toMatchObject({ ok: false, status: 405 });
    expect(decide("npm", "GET", "/-/whoami")).toMatchObject({ ok: false, status: 403 });
  });

  it("allows only model calls to the gateway", () => {
    expect(decide("gateway", "POST", "/v1/messages?beta=true").ok).toBe(true);
    expect(decide("gateway", "POST", "/v1/chat/completions").ok).toBe(true);
    expect(decide("gateway", "POST", "/v1/responses").ok).toBe(true);
    for (const [method, path] of [
      ["GET", "/v1/responses/resp_123"],
      ["DELETE", "/v1/responses/resp_123"],
      ["POST", "/v1/responses/resp_123/cancel"],
      ["POST", "/key/generate"],
      ["GET", "/key/info"],
      ["GET", "/v1/messages"],
      ["POST", "/model/new"],
      ["GET", "/"],
    ] as const) {
      expect(decide("gateway", method, path)).toMatchObject({ ok: false });
    }
  });

  it("refuses paths that could step out of a route", () => {
    for (const path of ["/v1/messages/../../key/generate", "/v1/messages/%2e%2e/key", "/v1/%2E%2E/key", "//key", "\\key", "key", "http://evil/v1/messages"]) {
      expect(decide("gateway", "POST", path).ok).toBe(false);
    }
    expect(decide("npm", "GET", "/a/../../etc/passwd").ok).toBe(false);
  });
});

describe("egress", () => {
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
      server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
    });

  function call(port: number, method: string, path: string, headers: Record<string, string> = {}, body?: string) {
    return new Promise<{ status: number; body: string; headers: Record<string, unknown> }>((resolve, reject) => {
      const outgoing = request({ port, host: "127.0.0.1", method, path, headers }, (answer) => {
        let text = "";
        answer.on("data", (chunk) => (text += chunk));
        answer.on("end", () => resolve({ status: answer.statusCode ?? 0, body: text, headers: answer.headers }));
      });
      outgoing.on("error", reject);
      outgoing.end(body);
    });
  }

  it("adds the key outside, whatever the guest sent, and passes only known headers", async () => {
    const seen: Record<string, unknown>[] = [];
    const upstream = await listen(
      createServer((incoming, outgoing) => {
        seen.push(incoming.headers);
        let body = "";
        incoming.on("data", (chunk) => (body += chunk));
        incoming.on("end", () => outgoing.writeHead(200, { "set-cookie": "a=b", "x-kept": "yes" }).end(`echo ${body}`));
      }),
    );
    const lines: EgressLogLine[] = [];
    const port = await listen(createEgress({ route: "gateway", sandbox: "s1", upstream: `http://127.0.0.1:${upstream}`, key: "real-key", log: (line) => lines.push(line) }));

    const answer = await call(port, "POST", "/v1/messages", { authorization: "Bearer guest", "x-api-key": "guest", cookie: "x", "x-secret": "1", "content-type": "application/json" }, "{}");
    expect(answer).toMatchObject({ status: 200, body: "echo {}" });
    expect(answer.headers["set-cookie"]).toBeUndefined();
    expect(answer.headers["x-kept"]).toBe("yes");
    expect(seen[0]).toMatchObject({ authorization: "Bearer real-key", "x-api-key": "real-key" });
    expect(seen[0]?.cookie).toBeUndefined();
    expect(seen[0]?.["x-secret"]).toBeUndefined();
    expect(JSON.stringify(lines)).not.toContain("real-key");
    expect(lines[0]).toMatchObject({ sandbox: "s1", route: "gateway", path: "/v1/messages", status: 200 });
  });

  it("never reaches upstream for a refused request, and logs the refusal", async () => {
    let reached = 0;
    const upstream = await listen(
      createServer((_incoming, outgoing) => {
        reached++;
        outgoing.end();
      }),
    );
    const lines: EgressLogLine[] = [];
    const port = await listen(createEgress({ route: "npm", sandbox: "s1", upstream: `http://127.0.0.1:${upstream}`, log: (line) => lines.push(line) }));
    expect((await call(port, "PUT", "/express", {}, "stolen")).status).toBe(405);
    expect(reached).toBe(0);
    expect(lines[0]).toMatchObject({ status: 405, refused: "downloads only" });
  });

  it("sends no credential to the npm registry", async () => {
    let auth: string | undefined = "unset";
    const upstream = await listen(
      createServer((incoming, outgoing) => {
        auth = incoming.headers.authorization;
        outgoing.end("{}");
      }),
    );
    const port = await listen(createEgress({ route: "npm", sandbox: "s1", upstream: `http://127.0.0.1:${upstream}`, log: () => undefined }));
    await call(port, "GET", "/express", { authorization: "Bearer guest" });
    expect(auth).toBeUndefined();
  });

  it("doesn't log a guest hanging up as the upstream failing", async () => {
    let reached = () => {};
    const arrived = new Promise<void>((resolve) => (reached = resolve));
    const upstream = await listen(createServer(() => reached()));
    const lines: EgressLogLine[] = [];
    const port = await listen(createEgress({ route: "npm", sandbox: "s1", upstream: `http://127.0.0.1:${upstream}`, log: (line) => lines.push(line) }));
    const outgoing = request({ port, host: "127.0.0.1", method: "GET", path: "/express" });
    outgoing.on("error", () => undefined);
    outgoing.end();
    await arrived;
    outgoing.destroy();
    await vi.waitFor(() => expect(lines).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(lines).toEqual([{ sandbox: "s1", route: "npm", method: "GET", path: "/express", status: 499, bytes: 0 }]);
  });

  describe("links in package metadata", () => {
    const LINKS = { from: "https://registry.example/", to: "http://10.0.2.100:4873/" };
    const packument = (base: string) => JSON.stringify({ name: "a", versions: { "1.0.0": { dist: { tarball: `${base}a/-/a-1.0.0.tgz` } }, "1.1.0": { dist: { tarball: `${base}a/-/a-1.1.0.tgz` } } } });

    it("point back at the mirror, so every package manager downloads through it", async () => {
      let encoding: unknown;
      const upstream = await listen(
        createServer((incoming, outgoing) => {
          encoding = incoming.headers["accept-encoding"];
          outgoing.writeHead(200, { "content-type": "application/vnd.npm.install-v1+json; charset=utf-8", "content-length": String(Buffer.byteLength(packument(LINKS.from))), etag: '"e1"' }).end(packument(LINKS.from));
        }),
      );
      const port = await listen(createEgress({ route: "npm", sandbox: "s1", upstream: `http://127.0.0.1:${upstream}`, links: LINKS, log: () => undefined }));
      const answer = await call(port, "GET", "/a", { "accept-encoding": "gzip" });
      expect(answer.body).toBe(packument(LINKS.to));
      expect(answer.body).not.toContain(LINKS.from);
      expect(Number(answer.headers["content-length"])).toBe(Buffer.byteLength(answer.body));
      expect(answer.headers.etag).toBe('"e1"');
      expect(encoding).toBe("identity");
    });

    it("leave a tarball, and anything that isn't JSON, byte for byte", async () => {
      const tarball = Buffer.from([0x1f, 0x8b, 8, 0, ...Buffer.from(LINKS.from)]);
      const upstream = await listen(createServer((_incoming, outgoing) => outgoing.writeHead(200, { "content-type": "application/octet-stream" }).end(tarball)));
      const port = await listen(createEgress({ route: "npm", sandbox: "s1", upstream: `http://127.0.0.1:${upstream}`, links: LINKS, log: () => undefined }));
      const got = await new Promise<Buffer>((resolve, reject) => {
        const outgoing = request({ port, host: "127.0.0.1", method: "GET", path: "/a/-/a-1.0.0.tgz" }, (answer) => {
          const parts: Buffer[] = [];
          answer.on("data", (chunk: Buffer) => parts.push(chunk));
          answer.on("end", () => resolve(Buffer.concat(parts)));
        });
        outgoing.on("error", reject);
        outgoing.end();
      });
      expect(got.equals(tarball)).toBe(true);
    });

    it("leave an error, and a compressed answer, alone", async () => {
      const upstream = await listen(
        createServer((incoming, outgoing) => {
          if (incoming.url === "/missing") outgoing.writeHead(404, { "content-type": "application/json" }).end(packument(LINKS.from));
          else outgoing.writeHead(200, { "content-type": "application/json", "content-encoding": "br" }).end(packument(LINKS.from));
        }),
      );
      const port = await listen(createEgress({ route: "npm", sandbox: "s1", upstream: `http://127.0.0.1:${upstream}`, links: LINKS, log: () => undefined }));
      expect((await call(port, "GET", "/missing")).body).toBe(packument(LINKS.from));
      expect((await call(port, "GET", "/a")).body).toBe(packument(LINKS.from));
    });

    it("are left alone on a route that doesn't ask for it", async () => {
      const upstream = await listen(createServer((_incoming, outgoing) => outgoing.writeHead(200, { "content-type": "application/json" }).end(packument(LINKS.from))));
      const port = await listen(createEgress({ route: "npm", sandbox: "s1", upstream: `http://127.0.0.1:${upstream}`, log: () => undefined }));
      expect((await call(port, "GET", "/a")).body).toBe(packument(LINKS.from));
    });
  });

  it("answers 502 when the upstream is down", async () => {
    const dead = await listen(createServer());
    servers.pop()?.close();
    const port = await listen(createEgress({ route: "npm", sandbox: "s1", upstream: `http://127.0.0.1:${dead}`, log: () => undefined }));
    expect((await call(port, "GET", "/express")).status).toBe(502);
  });
});

describe("AgentClient", () => {
  it("streams a command's output and exit code", async () => {
    const { host, guest, fromHost } = channel();
    const agent = new AgentClient(host, () => undefined);
    say(guest, { t: "ready" });
    await agent.ready;

    const seen: unknown[] = [];
    const reading = (async () => {
      for await (const part of agent.exec(["echo", "hi"], { cwd: "/work" })) seen.push(part);
    })();
    await new Promise((resolve) => setImmediate(resolve));
    expect(JSON.parse(fromHost[0] ?? "")).toMatchObject({ t: "exec", id: 1, cmd: ["echo", "hi"], cwd: "/work" });
    say(guest, { t: "out", id: 1, s: "stdout", d: "hi\n" });
    say(guest, { t: "exit", id: 1, c: 0 });
    await reading;
    expect(seen).toEqual([
      { type: "stdout", text: "hi\n" },
      { type: "exit", code: 0 },
    ]);
  });

  it("keeps a character split across two chunks whole", async () => {
    const { host, guest } = channel();
    const agent = new AgentClient(host, () => undefined);
    say(guest, { t: "ready" });
    await agent.ready;
    const seen: unknown[] = [];
    const reading = (async () => {
      for await (const part of agent.exec(["x"])) seen.push(part);
    })();
    await new Promise((resolve) => setImmediate(resolve));
    const bytes = Buffer.from(`${JSON.stringify({ t: "out", id: 1, s: "stdout", d: "é" })}\n`);
    const at = bytes.indexOf(0xc3) + 1;
    guest.write(bytes.subarray(0, at));
    await new Promise((resolve) => setImmediate(resolve));
    guest.write(bytes.subarray(at));
    say(guest, { t: "exit", id: 1, c: 0 });
    await reading;
    expect(seen[0]).toEqual({ type: "stdout", text: "é" });
  });

  it("tells the guest to stop a command nobody is reading any more", async () => {
    const { host, guest, fromHost } = channel();
    const agent = new AgentClient(host, () => undefined);
    say(guest, { t: "ready" });
    await agent.ready;
    const output = agent.exec(["x"]);
    const first = output.next();
    await new Promise((resolve) => setImmediate(resolve));
    say(guest, { t: "out", id: 1, s: "stdout", d: "a" });
    expect((await first).value).toEqual({ type: "stdout", text: "a" });
    await output.return?.();
    expect(JSON.parse(fromHost.at(-1) ?? "")).toEqual({ t: "kill", id: 1 });
  });

  it("can stop a command that's gone quiet, without waiting for it to print", async () => {
    const { host, guest, fromHost } = channel();
    const agent = new AgentClient(host, () => undefined);
    say(guest, { t: "ready" });
    await agent.ready;
    const output = agent.exec(["sleep", "600"]);
    const waiting = output.next();
    await new Promise((resolve) => setImmediate(resolve));
    await output.return?.();
    expect((await waiting).done).toBe(true);
    expect(JSON.parse(fromHost.at(-1) ?? "")).toEqual({ t: "kill", id: 1 });
  });

  for (const [name, line] of [
    ["isn't JSON", "not json"],
    ["has the wrong shape", JSON.stringify({ t: "out", id: "1", s: "stdout", d: "x" })],
    ["has an unknown type", JSON.stringify({ t: "root" })],
    ["has an extra field", JSON.stringify({ t: "ready", admin: true })],
  ] as const) {
    it(`treats a message that ${name} as a broken guest`, async () => {
      const { host, guest } = channel();
      let broken = "";
      const agent = new AgentClient(host, (reason) => (broken = reason));
      guest.write(`${line}\n`);
      await new Promise((resolve) => setImmediate(resolve));
      expect(broken).toContain("malformed");
      await expect(agent.ready).rejects.toThrow("malformed");
    });
  }

  it("treats an endless line as a broken guest", async () => {
    const { host, guest } = channel();
    let broken = "";
    new AgentClient(host, (reason) => (broken = reason));
    guest.write("x".repeat(3 * 1024 * 1024));
    await new Promise((resolve) => setImmediate(resolve));
    expect(broken).toContain("oversized");
  });

  it("ends a running command when the channel closes", async () => {
    const { host, guest } = channel();
    const agent = new AgentClient(host, () => undefined);
    say(guest, { t: "ready" });
    await agent.ready;
    const reading = (async () => {
      for await (const _ of agent.exec(["x"])) void _;
    })();
    await new Promise((resolve) => setImmediate(resolve));
    host.destroy();
    await expect(reading).rejects.toThrow("closed");
  });

  it("ignores a stale id", async () => {
    const { host, guest } = channel();
    let broken = "";
    const agent = new AgentClient(host, (reason) => (broken = reason));
    say(guest, { t: "ready" });
    await agent.ready;
    say(guest, { t: "exit", id: 99, c: 0 });
    await new Promise((resolve) => setImmediate(resolve));
    expect(broken).toBe("");
  });
});

describe("request limits", () => {
  const repo = { remote: "https://github.com/a/b.git", baseRef: "main" };

  it("refuses remotes that aren't plain https", () => {
    for (const remote of ["http://github.com/a/b", "ssh://git@github.com/a/b", "git@github.com:a/b", "file:///etc", "https://user:pass@github.com/a/b", "https://github.com/a/b?x=1", "--upload-pack=x"]) {
      expect(CreateRequest.safeParse({ repo: { ...repo, remote } }).success, remote).toBe(false);
    }
    expect(CreateRequest.safeParse({ repo }).success).toBe(true);
  });

  it("takes no repo, for a task that has none, but never a missing field", () => {
    expect(CreateRequest.safeParse({ repo: null }).success).toBe(true);
    expect(CreateRequest.safeParse({}).success).toBe(false);
  });

  it("refuses a ref git could read as an option", () => {
    for (const baseRef of ["--upload-pack=x", "-x", "a b", "a;b", ""]) {
      expect(CreateRequest.safeParse({ repo: { ...repo, baseRef } }).success, baseRef).toBe(false);
    }
    expect(CreateRequest.safeParse({ repo: { ...repo, baseRef: "feature/x-1.2" } }).success).toBe(true);
  });

  it("caps what a task can ask for", () => {
    for (const limits of [{ memoryMb: 100 }, { memoryMb: 999_999 }, { cpus: 64 }, { workDiskGb: 5000 }, { deadlineSeconds: 86_400 }, { extra: 1 }]) {
      expect(CreateRequest.safeParse({ repo, limits }).success, JSON.stringify(limits)).toBe(false);
    }
  });
});

describe("gitEnvironment", () => {
  const repo = (remote: string) => ({ remote, baseRef: "main" });
  const text = (env: Record<string, string>) => Object.values(env).join(" ");

  it("sends a token only to its own host", () => {
    expect(text(gitEnvironment(repo("https://github.com/a/b"), "tok", "/h"))).toContain("Authorization: Basic");
    expect(text(gitEnvironment(repo("https://evil.example/a/b"), "tok", "/h"))).not.toContain("Authorization");
    expect(text(gitEnvironment(repo("https://github.com.evil.example/a/b"), "tok", "/h"))).not.toContain("Authorization");
  });

  it("doesn't follow redirects with a token, and never runs the repo's hooks", () => {
    expect(text(gitEnvironment(repo("https://github.com/a/b"), "tok", "/h"))).toContain("http.followRedirects");
    const env = gitEnvironment(repo("https://github.com/a/b"), undefined, "/h");
    expect(text(env)).toContain("core.hooksPath");
    expect(text(env)).not.toContain("Authorization");
  });
});

describe("SandboxManager", () => {
  const dirs: string[] = [];
  const vms: ChildProcess[] = [];
  afterEach(async () => {
    for (const vm of vms.splice(0)) vm.kill("SIGKILL");
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  });

  /** A real process stands in for QEMU, so these tests prove it actually dies. */
  function platform(input: { guest?: (guest: PassThrough) => void; failDisk?: boolean } = {}): Platform & { lastVm(): ChildProcess | undefined; args: string[][]; sent: string[][] } {
    let last: ChildProcess | undefined;
    const args: string[][] = [];
    const sent: string[][] = [];
    return {
      args,
      sent,
      lastVm: () => last,
      buildWorkDisk: async (_repo, { file }) => {
        if (input.failDisk) throw new Error("no such repo");
        await writeFile(file, "");
      },
      createRootDisk: async (_base, file) => writeFile(file, ""),
      startVm: (vmArgs) => {
        args.push(vmArgs);
        last = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: ["ignore", "pipe", "pipe"] });
        vms.push(last);
        return last;
      },
      connectAgent: async () => {
        const { host, guest, fromHost } = channel();
        sent.push(fromHost);
        (input.guest ?? ((g) => say(g, { t: "ready" })))(guest);
        return host;
      },
      listen: (server) =>
        new Promise((resolve) => {
          server.listen(0, "127.0.0.1", () => resolve());
        }),
    };
  }
  async function manager(p: Platform, extra: { maxRunning?: number; gatewayUrl?: string; bootTimeoutMs?: number } = {}) {
    const root = await mkdtemp(join(tmpdir(), "wc-sandbox-"));
    dirs.push(root);
    return new SandboxManager({ root, image: IMAGE, platform: p, npmPolicy: new NpmPolicy({ malware: MalwareIndex.fromRecords([]) }), log: () => undefined, ...extra });
  }
  const repo = { remote: "https://github.com/a/b.git", baseRef: "main" };
  const exists = (path: string) =>
    stat(path).then(
      () => true,
      () => false,
    );
  const exited = (vm: ChildProcess | undefined) => new Promise<void>((resolve) => (vm?.exitCode !== null || vm?.signalCode !== null ? resolve() : vm?.once("exit", () => resolve())));

  describe("with download sources", () => {
    const sources = [{ id: "archives", host: "codeload.github.com", pathPrefix: "/snds/" }];
    const readyThen = (reply: object) => (guest: PassThrough) => {
      say(guest, { t: "ready" });
      setTimeout(() => say(guest, reply), 10);
    };

    it("gives the VM a gate, and its certificate and proxy before any command", async () => {
      const p = platform({ guest: readyThen({ t: "setup-done" }) });
      const m = await manager(p);
      const sandbox = await m.create({ repo, sources });
      expect(p.args[0]?.join(" ")).toContain("guestfwd=tcp:10.0.2.102:3128");
      const setup = JSON.parse(p.sent[0]?.[0] ?? "{}") as { t: string; ca: string; env: Record<string, string> };
      expect(setup.t).toBe("setup");
      expect(setup.ca).toMatch(/^-----BEGIN CERTIFICATE-----/);
      expect(setup.ca).not.toContain("PRIVATE KEY");
      expect(setup.env).toMatchObject({ HTTPS_PROXY: "http://10.0.2.102:3128", NO_PROXY: "10.0.2.100,10.0.2.101,localhost,127.0.0.1" });
      await sandbox.stop("done");
    });

    it("fails to start, and cleans up, if the guest can't be set up", async () => {
      const p = platform({ guest: readyThen({ t: "setup-failed", m: "read-only" }) });
      const m = await manager(p);
      await expect(m.create({ repo, sources })).rejects.toThrow("couldn't be set up: read-only");
      await exited(p.lastVm());
      expect(p.lastVm()?.signalCode).toBe("SIGKILL");
    });

    it("has no gate at all without sources", async () => {
      const p = platform();
      const m = await manager(p);
      const sandbox = await m.create({ repo });
      expect(p.args[0]?.join(" ")).not.toContain("10.0.2.102");
      expect(p.sent[0] ?? []).toEqual([]);
      await sandbox.stop("done");
    });

    it("refuses a source naming one of the server's own services", async () => {
      const m = await manager(platform());
      await expect(m.create({ repo, sources: [{ id: "x", host: "gateway" }] })).rejects.toThrow();
    });
  });

  it("kills the VM's own process and deletes its disks on stop", async () => {
    const p = platform();
    const m = await manager(p);
    const sandbox = await m.create({ repo });
    expect(await exists(sandbox.dir)).toBe(true);
    await sandbox.stop("done");
    expect(p.lastVm()?.signalCode).toBe("SIGKILL");
    expect(await exists(sandbox.dir)).toBe(false);
    expect(m.get(sandbox.id)).toBeUndefined();
  });

  it("kills the VM at its time limit, whatever it's doing", async () => {
    const p = platform();
    const m = await manager(p);
    const sandbox = await m.create({ repo, limits: { deadlineSeconds: 1 } });
    await sandbox.closed;
    expect(p.lastVm()?.signalCode).toBe("SIGKILL");
    expect(await exists(sandbox.dir)).toBe(false);
  });

  it("stops the sandbox when the VM dies by itself", async () => {
    const p = platform();
    const m = await manager(p);
    const sandbox = await m.create({ repo });
    p.lastVm()?.kill("SIGKILL");
    await sandbox.closed;
    expect(await exists(sandbox.dir)).toBe(false);
    expect(() => sandbox.exec(["true"])).toThrow("stopped");
  });

  it("stops the VM when the guest breaks the protocol", async () => {
    const p = platform({
      guest: (guest) => {
        say(guest, { t: "ready" });
        setTimeout(() => guest.write("garbage\n"), 20);
      },
    });
    const m = await manager(p);
    const sandbox = await m.create({ repo });
    await sandbox.closed;
    expect(p.lastVm()?.signalCode).toBe("SIGKILL");
  });

  it("kills a VM whose guest never answers, and cleans up", async () => {
    const p = platform({ guest: () => undefined });
    const m = await manager(p, { bootTimeoutMs: 50 });
    await expect(m.create({ repo })).rejects.toThrow("in time");
    await exited(p.lastVm());
    expect(p.lastVm()?.signalCode).toBe("SIGKILL");
  });

  it("cleans up when the repo can't be fetched, and doesn't start a VM", async () => {
    const p = platform({ failDisk: true });
    const m = await manager(p, { maxRunning: 1 });
    await expect(m.create({ repo })).rejects.toThrow("no such repo");
    expect(p.lastVm()).toBeUndefined();
    // The failed one doesn't still count against the limit.
    await expect(m.create({ repo })).rejects.toThrow("no such repo");
  });

  it("refuses more than its limit, counting those still starting", async () => {
    const m = await manager(platform(), { maxRunning: 1 });
    const first = m.create({ repo });
    await expect(m.create({ repo })).rejects.toBeInstanceOf(TooManySandboxes);
    await (await first).stop("done");
    await (await m.create({ repo })).stop("done");
  });

  it("offers a route to models only with both a key and a gateway", async () => {
    const p = platform();
    const line = () => p.args.at(-1)?.join(" ") ?? "";
    const m = await manager(p, { gatewayUrl: "http://gateway:4000" });
    await (await m.create({ repo })).stop("done");
    expect(line()).not.toContain("gateway.sock");
    await (await m.create({ repo, gatewayKey: "k" })).stop("done");
    expect(line()).toContain("gateway.sock");
  });

  it("never puts the gateway key in the VM's arguments", async () => {
    const p = platform();
    const m = await manager(p, { gatewayUrl: "http://gateway:4000" });
    const sandbox = await m.create({ repo, gatewayKey: "secret-key-value" });
    expect(p.args.at(-1)?.join(" ")).not.toContain("secret-key-value");
    expect(sandbox.gateway.apiKey).not.toContain("secret-key-value");
    await sandbox.stop("done");
  });

  it("is safe to stop twice", async () => {
    const m = await manager(platform());
    const sandbox = await m.create({ repo });
    await Promise.all([sandbox.stop("a"), sandbox.stop("b")]);
  });

  it("clears what a previous run left", async () => {
    const m = await manager(platform());
    const sandbox = await m.create({ repo });
    await m.sweep();
    expect(await exists(sandbox.dir)).toBe(false);
    await sandbox.stop("done");
  });
});

describe("createApi", () => {
  const TOKEN = "a-long-enough-token-for-tests";
  const servers: Server[] = [];
  afterEach(() => {
    for (const server of servers.splice(0)) {
      server.closeAllConnections();
      server.close();
    }
  });
  async function serve(manager: Parameters<typeof createApi>[0]) {
    const server = createApi(manager, TOKEN);
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }
  const none = { create: async () => { throw new Error("unexpected"); }, get: () => undefined };
  const authed = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };

  it("refuses anything without the token, and answers health without one", async () => {
    const base = await serve(none);
    expect((await fetch(`${base}/health`)).status).toBe(200);
    for (const authorization of ["", "Bearer wrong", `Bearer ${TOKEN}x`]) {
      expect((await fetch(`${base}/sandboxes`, { method: "POST", headers: { authorization }, body: "{}" })).status).toBe(401);
    }
  });

  it("refuses a malformed request", async () => {
    const base = await serve(none);
    expect((await fetch(`${base}/sandboxes`, { method: "POST", headers: authed, body: "nope" })).status).toBe(400);
    expect((await fetch(`${base}/sandboxes`, { method: "POST", headers: authed, body: JSON.stringify({ repo: { remote: "file:///etc", baseRef: "main" } }) })).status).toBe(400);
    expect((await fetch(`${base}/sandboxes/not-an-id/exec`, { method: "POST", headers: authed, body: "{}" })).status).toBe(404);
    expect((await fetch(`${base}/sandboxes/0123456789abcdef`, { method: "DELETE", headers: authed })).status).toBe(404);
  });

  it("doesn't hand the gateway key back", async () => {
    const sandbox = { id: "0123456789abcdef", workdir: "/work", gateway: { baseUrl: "http://x", apiKey: "held-outside-the-sandbox" } };
    const base = await serve({ create: async () => sandbox as never, get: () => undefined });
    const answer = await fetch(`${base}/sandboxes`, { method: "POST", headers: authed, body: JSON.stringify({ repo: { remote: "https://github.com/a/b", baseRef: "main" }, gatewayKey: "secret-key-value" }) });
    expect(answer.status).toBe(201);
    expect(await answer.text()).not.toContain("secret-key-value");
  });

  it("streams a command as lines of JSON", async () => {
    const sandbox = {
      exec: async function* () {
        yield { type: "stdout", text: "hi" };
        yield { type: "exit", code: 0 };
      },
    };
    const base = await serve({ create: none.create, get: () => sandbox as never });
    const answer = await fetch(`${base}/sandboxes/0123456789abcdef/exec`, { method: "POST", headers: authed, body: JSON.stringify({ command: ["echo", "hi"] }) });
    expect((await answer.text()).trim().split("\n").map((line) => JSON.parse(line))).toEqual([
      { type: "stdout", text: "hi" },
      { type: "exit", code: 0 },
    ]);
  });
});

describe("a work disk with no repo", () => {
  it("is an empty git repo with one commit, so what the task writes shows as changes", async () => {
    const dir = await mkdtemp(join(tmpdir(), "work-disk-"));
    try {
      await buildWorkDisk(null, { file: join(dir, "work.img"), scratch: join(dir, "repo"), sizeGb: 1 });
      expect((await stat(join(dir, "work.img"))).size).toBe(1024 ** 3);
      // The scratch checkout is gone once the disk is written.
      await expect(stat(join(dir, "repo"))).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
