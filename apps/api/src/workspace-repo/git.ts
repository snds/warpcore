import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkspaceRepoTrouble } from "@warpcore/contracts/workspace-repo";

/** GitHub's own host key, from https://api.github.com/meta. Its port 443 door, since many networks close 22. */
const GITHUB = "[ssh.github.com]:443 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl\n";
export const gitHubAddress = (repo: string) => `ssh://git@ssh.github.com:443/${repo}.git`;

/** Quick on a small change; a first copy of a big repo takes minutes. */
const TIMEOUT = 15 * 60_000;

export class GitFailed extends Error {
  constructor(
    readonly trouble: WorkspaceRepoTrouble,
    message: string,
  ) {
    super(message);
  }
}

/** What git's words mean for the person. */
export function troubleIn(words: string): WorkspaceRepoTrouble {
  if (/permission denied|repository not found|does not appear to be a git repository|' does not exist|not found\.?\s*$/im.test(words)) return "no-access";
  if (/could not resolve|timed? ?out|connection (refused|reset|closed)|network is unreachable|no route to host|broken pipe|early eof|unexpected disconnect/i.test(words)) return "unreachable";
  return "failed";
}

const program = (file: string, args: string[], env: NodeJS.ProcessEnv) =>
  new Promise<string>((resolve, reject) =>
    execFile(file, args, { env, timeout: TIMEOUT, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => (error ? reject(new GitFailed(troubleIn(stderr || error.message), (stderr || error.message).trim())) : resolve(stdout))),
  );

/** The machine's own git settings stay out of it: no sign-in helpers, no hooks, nothing that runs a program from the repo. */
const PLAIN = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", GIT_EDITOR: "true", LC_ALL: "C" };
const SAFE = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "gc.auto=0", "-c", "user.name=Warpcore", "-c", "user.email=warpcore@localhost", "-c", "commit.gpgsign=false"];

export type Git = (...args: string[]) => Promise<string>;

/** Git with the server's key for GitHub, which is on disk only while `work` runs. */
export async function withKey<T>(privateKey: string, work: (git: Git) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), "warpcore-git-"));
  try {
    const [key, hosts] = [join(folder, "key"), join(folder, "hosts")];
    await writeFile(key, privateKey, { mode: 0o600 });
    await writeFile(hosts, GITHUB);
    const ssh = `ssh -F /dev/null -i '${key}' -o IdentitiesOnly=yes -o IdentityAgent=none -o UserKnownHostsFile='${hosts}' -o StrictHostKeyChecking=yes -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15`;
    return await work((...args) => program("git", [...SAFE, ...args], { PATH: process.env.PATH, HOME: folder, ...PLAIN, GIT_SSH_COMMAND: ssh }));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** A key that opens one repo, once GitHub has its public half. */
export async function makeKey(): Promise<{ publicKey: string; privateKey: string }> {
  const folder = await mkdtemp(join(tmpdir(), "warpcore-key-"));
  try {
    const file = join(folder, "key");
    await program("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "warpcore", "-f", file], { PATH: process.env.PATH });
    const [privateKey, publicKey] = await Promise.all([readFile(file, "utf8"), readFile(`${file}.pub`, "utf8")]);
    return { privateKey, publicKey: publicKey.trim() };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
