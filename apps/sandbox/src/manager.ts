import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readdir, rm } from "node:fs/promises";
import type { Server } from "node:http";
import { type Socket, connect } from "node:net";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { promisify } from "node:util";
import type { SandboxHandle, SandboxOutput } from "@warpcore/contracts";
import { AgentClient } from "./agent.js";
import { CertificateAuthority } from "./certs.js";
import { type EgressLogLine, createEgress } from "./egress.js";
import { type GateLogLine, createGate, guestProxyEnv } from "./gate.js";
import { CreateRequest, ExecRequest, Limits, type RepoSource } from "./limits.js";
import type { NpmPolicy } from "./npm-policy.js";
import { GATE, type GuestImage, MODEL_ROUTE, NPM_MIRROR, qemuArgs, socketsIn } from "./qemu.js";
import { buildWorkDisk } from "./repo.js";

const run = promisify(execFile);

/** The parts that touch the machine, so the lifecycle can be tested anywhere. */
export type Platform = {
  buildWorkDisk(repo: RepoSource | null, input: { file: string; scratch: string; sizeGb: number }): Promise<void>;
  createRootDisk(base: string, file: string): Promise<void>;
  /** Started directly, never through a wrapper: killing this process has to kill the VM. */
  startVm(args: string[]): ChildProcess;
  connectAgent(socket: string, deadline: number): Promise<Duplex>;
  listen(server: Server, socket: string): Promise<void>;
};

export function realPlatform(gitToken?: string): Platform {
  return {
    buildWorkDisk: (repo, input) => buildWorkDisk(repo, { ...input, ...(gitToken ? { token: gitToken } : {}) }),
    createRootDisk: async (base, file) => {
      await run("qemu-img", ["create", "-q", "-f", "qcow2", "-b", base, "-F", "qcow2", file]);
    },
    startVm: (args) => spawn("qemu-system-x86_64", args, { stdio: ["ignore", "pipe", "pipe"] }),
    connectAgent: async (socket, deadline) => {
      for (;;) {
        try {
          return await new Promise<Socket>((resolve, reject) => {
            const attempt = connect(socket);
            attempt.once("connect", () => resolve(attempt));
            attempt.once("error", reject);
          });
        } catch (error) {
          if (Date.now() > deadline) throw error;
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
      }
    },
    listen: (server, socket) =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(socket, () => resolve());
      }),
  };
}

export type ManagerOptions = {
  /** Holds each VM's disks and sockets. Emptied on start: a VM never outlives the manager. */
  root: string;
  image: GuestImage;
  gatewayUrl?: string;
  npmUpstream?: string;
  /** Required, so no mirror runs without its malware and release-age checks. */
  npmPolicy: NpmPolicy;
  maxRunning?: number;
  bootTimeoutMs?: number;
  platform: Platform;
  log?: (line: EgressLogLine | GateLogLine | { sandbox: string; event: string; detail?: string }) => void;
  /** Extra certificates the gate trusts upstream. Tests only. */
  upstreamCa?: string[];
};

export class TooManySandboxes extends Error {}
export class SandboxGone extends Error {}

const CONSOLE_TAIL = 8 * 1024;

export class Sandbox implements SandboxHandle {
  readonly workdir = "/work";
  /** The key itself stays with the manager, which adds it on the way out. Engines need something to send. */
  readonly gateway = { baseUrl: `http://${MODEL_ROUTE.address}:${MODEL_ROUTE.port}`, apiKey: "held-outside-the-sandbox" };
  readonly closed: Promise<void>;
  vm: ChildProcess | null = null;
  servers: Server[] = [];
  deadline: NodeJS.Timeout | null = null;
  agent: AgentClient | null = null;
  console = "";
  stopping = false;
  private finish!: () => void;

  constructor(
    readonly id: string,
    readonly dir: string,
    private readonly teardown: (sandbox: Sandbox) => Promise<void>,
  ) {
    this.closed = new Promise((resolve) => {
      this.finish = resolve;
    });
  }

  get vmPid(): number | undefined {
    return this.vm?.pid;
  }

  exec(command: string[], options: { env?: Record<string, string>; cwd?: string } = {}): AsyncIterable<SandboxOutput> {
    const request = ExecRequest.parse({ command, ...options });
    if (!this.agent || this.stopping) throw new SandboxGone(`sandbox ${this.id} has stopped`);
    return this.agent.exec(request.command, { ...(request.env ? { env: request.env } : {}), ...(request.cwd ? { cwd: request.cwd } : {}) });
  }

  /** Safe to call more than once. Resolves when the VM has gone and its disks are deleted. */
  async stop(reason: string): Promise<void> {
    if (!this.stopping) {
      this.stopping = true;
      this.agent?.close(reason);
      try {
        await this.teardown(this);
      } finally {
        this.finish();
      }
    }
    return this.closed;
  }
}

export class SandboxManager {
  private readonly running = new Map<string, Sandbox>();
  private starting = 0;
  private readonly log: NonNullable<ManagerOptions["log"]>;

  constructor(private readonly options: ManagerOptions) {
    this.log = options.log ?? ((line) => console.log(JSON.stringify(line)));
  }

  /** Clears what a previous run left. Its VMs died with it, since they were its children in this container. */
  async sweep(): Promise<void> {
    await mkdir(this.options.root, { recursive: true });
    for (const name of await readdir(this.options.root)) {
      await rm(join(this.options.root, name), { recursive: true, force: true });
    }
  }

  get(id: string): Sandbox | undefined {
    return this.running.get(id);
  }

  async create(input: CreateRequest): Promise<Sandbox> {
    const request = CreateRequest.parse(input);
    const limits = Limits.parse(request.limits);
    if (this.running.size + this.starting >= (this.options.maxRunning ?? 4)) throw new TooManySandboxes("too many sandboxes running");
    this.starting++;
    const id = randomBytes(8).toString("hex");
    const dir = join(this.options.root, id);
    const { platform, image } = this.options;
    const sandbox = new Sandbox(id, dir, (s) => this.teardown(s));
    try {
      await mkdir(dir, { recursive: true });
      await platform.buildWorkDisk(request.repo, { file: join(dir, "work.img"), scratch: join(dir, "repo"), sizeGb: limits.workDiskGb });
      await platform.createRootDisk(image.rootDisk, join(dir, "root.qcow2"));

      const sockets = socketsIn(dir);
      const npmUpstream = this.options.npmUpstream ?? "https://registry.npmjs.org";
      const npm = createEgress({
        route: "npm",
        sandbox: id,
        upstream: npmUpstream,
        // Tarballs come through the mirror too, whichever package manager asks.
        links: { from: `${npmUpstream.replace(/\/$/, "")}/`, to: `http://${NPM_MIRROR.address}:${NPM_MIRROR.port}/` },
        policy: this.options.npmPolicy,
        log: this.log,
      });
      sandbox.servers.push(npm);
      await platform.listen(npm, sockets.npm);
      const models = Boolean(request.gatewayKey && this.options.gatewayUrl);
      if (models) {
        const gateway = createEgress({ route: "gateway", sandbox: id, upstream: this.options.gatewayUrl as string, ...(request.gatewayKey ? { key: request.gatewayKey } : {}), log: this.log });
        sandbox.servers.push(gateway);
        await platform.listen(gateway, sockets.gateway);
      }

      // Only a VM whose user listed sources has a gate, and only to those.
      const authority = request.sources.length ? new CertificateAuthority(id) : null;
      if (authority) {
        const gate = createGate({ sandbox: id, sources: request.sources, authority, log: this.log, ...(this.options.upstreamCa ? { upstreamCa: this.options.upstreamCa } : {}) });
        sandbox.servers.push(gate);
        await platform.listen(gate, sockets.gate);
      }

      const vm = platform.startVm(qemuArgs({ dir, image, limits, models, gate: Boolean(authority) }));
      sandbox.vm = vm;
      const keepTail = (chunk: Buffer) => {
        sandbox.console = (sandbox.console + chunk.toString("utf8")).slice(-CONSOLE_TAIL);
      };
      vm.stdout?.on("data", keepTail);
      vm.stderr?.on("data", keepTail);
      vm.once("exit", () => void sandbox.stop("the VM stopped"));
      vm.once("error", () => void sandbox.stop("the VM couldn't start"));

      // The deadline starts here, so it covers a guest that never answers as well as one that runs too long.
      sandbox.deadline = setTimeout(() => {
        this.log({ sandbox: id, event: "deadline" });
        void sandbox.stop("the sandbox reached its time limit");
      }, limits.deadlineSeconds * 1000);

      const bootTimeout = this.options.bootTimeoutMs ?? 30_000;
      const stream = await platform.connectAgent(sockets.agent, Date.now() + bootTimeout);
      if (sandbox.stopping) {
        stream.destroy();
        throw new SandboxGone(`the VM stopped while starting: ${sandbox.console.trim().slice(-400)}`);
      }
      sandbox.agent = new AgentClient(stream, (reason) => void sandbox.stop(reason));
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          sandbox.agent.ready,
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error("the guest didn't start in time")), bootTimeout);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
      if (authority) {
        let setupTimer: NodeJS.Timeout | undefined;
        try {
          await Promise.race([
            sandbox.agent.setup(authority.certPem, guestProxyEnv(GATE.address, GATE.port, [NPM_MIRROR.address, MODEL_ROUTE.address])),
            new Promise((_, reject) => {
              setupTimer = setTimeout(() => reject(new Error("the guest didn't set up its gate in time")), bootTimeout);
            }),
          ]);
        } finally {
          clearTimeout(setupTimer);
        }
      }
      this.running.set(id, sandbox);
      this.log({ sandbox: id, event: "started" });
      return sandbox;
    } catch (error) {
      const tail = sandbox.console.trim().slice(-400);
      this.log({ sandbox: id, event: "failed to start", ...(tail ? { detail: tail } : {}) });
      await sandbox.stop("failed to start");
      throw error;
    } finally {
      this.starting--;
    }
  }

  private async teardown(sandbox: Sandbox): Promise<void> {
    if (sandbox.deadline) clearTimeout(sandbox.deadline);
    this.running.delete(sandbox.id);
    const vm = sandbox.vm;
    // No pid means it never started, and it'll never send an exit either.
    if (vm && vm.pid !== undefined && vm.exitCode === null && vm.signalCode === null) {
      const gone = new Promise<void>((resolve) => vm.once("exit", () => resolve()));
      vm.kill("SIGKILL");
      await gone;
    }
    for (const server of sandbox.servers) {
      server.closeAllConnections();
      server.close();
    }
    await rm(sandbox.dir, { recursive: true, force: true, maxRetries: 3 });
    this.log({ sandbox: sandbox.id, event: "stopped" });
  }

  async stopAll(reason: string): Promise<void> {
    await Promise.all([...this.running.values()].map((sandbox) => sandbox.stop(reason)));
  }
}
