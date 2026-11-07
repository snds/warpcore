// Runs commands for the manager, over a serial port only root in the guest can open.
import { spawn } from "node:child_process";
import { createReadStream, createWriteStream, openSync, readdirSync, readFileSync } from "node:fs";

const name = readdirSync("/sys/class/virtio-ports").find((p) => readFileSync(`/sys/class/virtio-ports/${p}/name`, "utf8").trim() === "warpcore.agent");
if (!name) process.exit(1);
// The port can only be opened once, so both directions share one descriptor.
const fd = openSync(`/dev/${name}`, "r+");
const input = createReadStream(null, { fd, autoClose: false, encoding: "utf8" });
const output = createWriteStream(null, { fd, autoClose: false });

const send = (message) => output.write(JSON.stringify(message) + "\n");
const running = new Map();

const BASE_ENV = {
  PATH: "/usr/local/bin:/usr/bin:/bin",
  HOME: "/home/task",
  USER: "task",
  LANG: "C.UTF-8",
  npm_config_registry: "http://10.0.2.100:4873/",
  npm_config_audit: "false",
  npm_config_fund: "false",
  npm_config_update_notifier: "false",
  // The repo is a disk of its own. With no store on that disk, pnpm makes one at its root, which is the repo,
  // and the store lands in the task's diff. Here it's copied from instead of hard-linked: slower, but outside.
  npm_config_store_dir: "/home/task/.local/share/pnpm/store",
};

function exec({ id, cmd, env, cwd }) {
  // The wrapper hands back the out-of-memory protection before the command starts.
  const child = spawn("/bin/sh", ["-c", 'echo 0 > /proc/self/oom_score_adj; exec "$0" "$@"', ...cmd], {
    uid: 1000,
    gid: 1000,
    cwd: cwd ?? "/work",
    env: { ...BASE_ENV, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  running.set(id, child);
  for (const stream of ["stdout", "stderr"]) {
    const source = child[stream];
    source.setEncoding("utf8");
    source.on("data", (text) => {
      if (!send({ t: "out", id, s: stream, d: text })) {
        source.pause();
        output.once("drain", () => source.resume());
      }
    });
  }
  child.on("error", (error) => {
    running.delete(id);
    send({ t: "out", id, s: "stderr", d: `${error.message}\n` });
    send({ t: "exit", id, c: 127 });
  });
  child.on("close", (code, signal) => {
    if (!running.delete(id)) return;
    send({ t: "exit", id, c: code ?? 128 + (signal === "SIGKILL" ? 9 : 15) });
  });
}

let buffered = "";
input.on("data", (chunk) => {
  buffered += chunk;
  for (let at = buffered.indexOf("\n"); at >= 0; at = buffered.indexOf("\n")) {
    const message = JSON.parse(buffered.slice(0, at));
    buffered = buffered.slice(at + 1);
    if (message.t === "exec") exec(message);
    if (message.t === "kill") {
      const child = running.get(message.id);
      if (child?.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          // Already gone.
        }
      }
    }
  }
});
input.on("end", () => process.exit(0));
input.on("error", () => process.exit(1));
send({ t: "ready" });
