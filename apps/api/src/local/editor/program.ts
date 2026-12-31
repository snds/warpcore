import { execFile } from "node:child_process";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Part } from "../models/helper";

/**
 * VS Code for code mode: code-server (MIT), which is VS Code served to a page. One version, checked against the hash
 * written here, so what runs is what was read. A new version means new hashes, and another look at everything Warpcore
 * changes in it. Its project publishes no build for Windows.
 */
export const VERSION = "4.151.0";
const release = (name: string, bytes: number, sha256: string): Part => ({ url: `https://github.com/coder/code-server/releases/download/v${VERSION}/code-server-${VERSION}-${name}.tar.gz`, bytes, sha256 });
const BUILDS: Record<string, Part> = {
  "darwin-arm64": release("macos-arm64", 215_624_849, "8c52d4e66586bd2ba4c5d29ebd013d9a6a6f0e66f4d7ce65f56c9d09aa78cdc5"),
  "darwin-x64": release("macos-amd64", 230_105_176, "91fd50e7cc3671f37975b97d4ae47fd91d8e5a4a65fcc4a8c6b15dfa6b8457f8"),
  "linux-x64": release("linux-amd64", 223_948_752, "91df6a8166151ff511b353a9e6b55eb07ac510c72f22d1ec2b6283e97a3bdd1a"),
};
export const build = (): Part | null => BUILDS[`${process.platform}-${process.arch}`] ?? null;

/** What it takes up once unpacked, rounded up. */
export const UNPACKED = 700e6;

/** Unpacks it beside where it goes, so a folder with its name is always whole. Older versions go. */
export async function unpack(folder: string, archive: string, signal: AbortSignal): Promise<void> {
  const half = join(folder, "unpacking");
  await rm(half, { recursive: true, force: true });
  await mkdir(half, { recursive: true });
  await new Promise<void>((resolve, reject) => execFile("tar", ["-xzf", archive, "--strip-components", "1", "-C", half], { signal }, (err) => (err ? reject(err) : resolve())));
  await rename(half, join(folder, VERSION));
  await Promise.all((await readdir(folder)).filter((it) => it !== VERSION).map((it) => rm(join(folder, it), { recursive: true, force: true })));
}
