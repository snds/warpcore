import { execFile } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { promisify } from "node:util";
import type { RepoSource } from "./limits.js";

const run = promisify(execFile);

/** Credentials go through the environment, so they're never in `ps` or the repo's config, and never on the disk the guest gets. */
export function gitEnvironment(repo: RepoSource, token: string | undefined, home: string): Record<string, string> {
  const config: [string, string][] = [
    ["protocol.allow", "never"],
    ["protocol.https.allow", "always"],
    ["core.hooksPath", "/dev/null"],
    ["credential.helper", ""],
  ];
  // Only to the host the token belongs to, and not to wherever that host might redirect.
  if (token && new URL(repo.remote).hostname === "github.com") {
    const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
    config.push(["http.extraHeader", `Authorization: Basic ${basic}`], ["http.followRedirects", "false"]);
  }
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_COUNT: String(config.length),
  };
  config.forEach(([key, value], index) => {
    env[`GIT_CONFIG_KEY_${index}`] = key;
    env[`GIT_CONFIG_VALUE_${index}`] = value;
  });
  return env;
}

/**
 * Fetches the repo outside the VM and writes it to a new disk. The disk's size is the task's hard
 * limit on space. No hooks run and no submodules are fetched here, so nothing from the repo executes
 * outside the VM. The disk's file is sparse.
 */
export async function buildWorkDisk(repo: RepoSource, input: { file: string; scratch: string; sizeGb: number; token?: string }): Promise<void> {
  const checkout = `${input.scratch}/checkout`;
  const home = `${input.scratch}/home`;
  await mkdir(checkout, { recursive: true });
  await mkdir(home, { recursive: true });
  const options = { env: gitEnvironment(repo, input.token, home), cwd: checkout, timeout: 600_000 };
  try {
    await run("git", ["init", "-q", "-b", "task"], options);
    await run("git", ["remote", "add", "origin", repo.remote], options);
    await run("git", ["fetch", "-q", "--depth", "1", "--no-recurse-submodules", "origin", repo.baseRef], options);
    await run("git", ["reset", "-q", "--hard", "FETCH_HEAD"], options);
    await run("mke2fs", ["-q", "-t", "ext4", "-m", "0", "-d", checkout, "-F", input.file, `${input.sizeGb}G`], { timeout: 600_000 });
  } finally {
    await rm(input.scratch, { recursive: true, force: true });
  }
}
