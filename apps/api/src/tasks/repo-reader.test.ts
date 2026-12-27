import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { run } from "../local/models/programs";
import type { GitHub } from "./apply";
import { createRepoReader } from "./repo-reader";

const REMOTE = "https://github.com/ana/site.git";
let dir = "";
let first = "";
const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "repo-reader-"));
  git("init", "-q", "-b", "main");
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "src/é space.ts"), "one\n");
  writeFileSync(join(dir, "logo.png"), Buffer.from([0, 1, 2]));
  git("add", ".");
  git("commit", "-qm", "one");
  first = git("rev-parse", "HEAD");
  writeFileSync(join(dir, "src/é space.ts"), "two\n");
  git("commit", "-qam", "two");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const here = { git: (at: string, args: string[]) => run("git", ["-C", at, ...args]), dirOf: async (repo: string) => (repo === "ana/site" ? dir : null) };
const github = { paths: async () => ({ files: ["from-github.md"], more: false }), fileAt: async (_: unknown, path: string, at: string) => `${path} at ${at}` } as unknown as GitHub;

describe("reading a chat's repo", () => {
  it("reads the copy on this computer, now and as it was", async () => {
    const reader = createRepoReader({ github: null, here });
    expect(await reader.list(REMOTE, "main")).toEqual({ files: ["logo.png", "src/é space.ts"], more: false });
    expect(await reader.text(REMOTE, "main", "src/é space.ts")).toBe("two\n");
    expect(await reader.text(REMOTE, "main", "src/é space.ts", first)).toBe("one\n");
    expect(await reader.text(REMOTE, "main", "logo.png")).toBeNull();
    expect(await reader.text(REMOTE, "main", "gone.ts")).toBeNull();
  });

  it("asks GitHub for a repo, a branch, or a commit that isn't here", async () => {
    const reader = createRepoReader({ github, here });
    expect(await reader.list("https://github.com/ana/other", "main")).toEqual({ files: ["from-github.md"], more: false });
    expect(await reader.list(REMOTE, "elsewhere")).toEqual({ files: ["from-github.md"], more: false });
    expect(await reader.text(REMOTE, "main", "a.ts", "a".repeat(40))).toBe(`a.ts at ${"a".repeat(40)}`);
  });

  it("knows nothing off GitHub, and takes a branch's name only as a name", async () => {
    const reader = createRepoReader({ github: null, here });
    expect(await reader.list("https://gitlab.com/ana/site", "main")).toBeNull();
    expect(await reader.list(REMOTE, "--output=/tmp/x")).toBeNull();
  });
});
