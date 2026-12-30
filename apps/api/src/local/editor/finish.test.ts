import { execFileSync } from "node:child_process";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { run } from "../models/programs";
import { createFinish, FinishError, wordsForCommit } from "./finish";

const REPO = "ana/site";
let root: string;
let dir: string;
const git = (...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const there = (...args: string[]) => execFileSync("git", ["-C", join(root, "ana", "site.git"), ...args], { encoding: "utf8" }).trim();
const save = (name: string, text: string) => writeFile(join(dir, name), text);

/** GitHub's pull requests, as far as finishing asks. */
function github() {
  const made: { title: string; head: string; base: string; body: string }[] = [];
  const state = { down: false };
  const fetchFn = (async (url: string, init?: RequestInit) => {
    if (state.down) throw new Error("down");
    if (init?.method === "POST") {
      made.push(JSON.parse(init.body as string));
      return Response.json({ html_url: `https://github.com/${REPO}/pull/${made.length}`, number: made.length }, { status: 201 });
    }
    const head = new URL(url).searchParams.get("head");
    return Response.json(made.flatMap((it, at) => (`ana:${it.head}` === head ? [{ html_url: `https://github.com/${REPO}/pull/${at + 1}`, number: at + 1 }] : [])));
  }) as typeof fetch;
  return { made, state, fetchFn };
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "warpcore-finish-"));
  dir = join(root, "site");
  // A folder stands in for GitHub: its address ends the way the repo's does.
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(root, "ana", "site.git")]);
  execFileSync("git", ["init", "-q", "-b", "main", dir]);
  for (const [name, value] of [["user.name", "Ana"], ["user.email", "ana@example.com"], ["commit.gpgsign", "false"]]) git("config", name!, value!);
  git("remote", "add", "origin", join(root, "ana", "site.git"));
  await save("a.txt", "a\n");
  git("add", "-A");
  git("commit", "-qm", "First");
  git("push", "-q", "-u", "origin", "main");
});
afterEach(() => rm(root, { recursive: true, force: true }));

const start = () => {
  const hub = github();
  const ask = (at: string, args: string[]) => run("git", ["-C", at, ...args]);
  const finish = createFinish({ tools: { folderOf: async (repo) => (repo === REPO ? dir : null), git: ask, change: ask, signInFor: async () => "token" }, fetchFn: hub.fetchFn });
  return { ...hub, finish };
};

describe("finishing work in the person's own folder", () => {
  it("says what's there: files, commits, and nothing", async () => {
    const { finish } = start();
    expect(await finish.look(REPO)).toEqual({ branch: "main", base: "main", changed: 0, ahead: 0, unsent: 0, pull: null });
    await save("a.txt", "b\n");
    await save("new file.txt", "n\n");
    expect(await finish.look(REPO)).toMatchObject({ changed: 2 });
    expect(await finish.look("ana/other")).toBeNull();
  });

  it("opens a pull request from a branch of its own, and leaves main where it was", async () => {
    const { finish, made } = start();
    const main = git("rev-parse", "main");
    await save("a.txt", "b\n");
    const { url, work } = await finish.finish(REPO, "pull_request");
    expect(url).toBe("https://github.com/ana/site/pull/1");
    expect(work).toEqual({ branch: "update-a-txt", base: "main", changed: 0, ahead: 1, unsent: 0, pull: url });
    expect(made).toEqual([{ title: "Update a.txt", head: "update-a-txt", base: "main", body: "" }]);
    expect(git("rev-parse", "main")).toBe(main);
    expect(there("rev-parse", "main")).toBe(main);
    expect(there("log", "-1", "--format=%an %s", "update-a-txt")).toBe("Ana Update a.txt");
  });

  it("adds to the pull request that's open, and doesn't take a branch name that's taken", async () => {
    const { finish, made } = start();
    git("branch", "update-a-txt");
    await save("a.txt", "b\n");
    await finish.finish(REPO, "pull_request");
    expect(made[0]!.head).toBe("update-a-txt-2");
    await save("a.txt", "c\n");
    expect((await finish.finish(REPO, "pull_request")).url).toBe("https://github.com/ana/site/pull/1");
    expect(made).toHaveLength(1);
    expect(there("rev-list", "--count", "main..update-a-txt-2")).toBe("2");
  });

  it("commits only, or commits and pushes, on the branch it's on", async () => {
    const { finish, made } = start();
    await save("a.txt", "b\n");
    expect((await finish.finish(REPO, "commit")).work).toMatchObject({ branch: "main", changed: 0, unsent: 1 });
    expect(there("log", "-1", "--format=%s", "main")).toBe("First");
    // Nothing new to commit, and one still to push.
    expect((await finish.finish(REPO, "commit_push")).work).toMatchObject({ unsent: 0 });
    expect(there("log", "-1", "--format=%s", "main")).toBe("Update a.txt");
    expect(made).toHaveLength(0);
    await expect(finish.finish(REPO, "commit_push")).rejects.toThrow("There's nothing to finish.");
  });

  it("commits just what was staged, when something was", async () => {
    const { finish } = start();
    await save("a.txt", "b\n");
    await save("later.txt", "l\n");
    git("add", "a.txt");
    expect((await finish.finish(REPO, "commit")).work).toMatchObject({ changed: 1 });
    expect(git("show", "--name-only", "--format=", "HEAD")).toBe("a.txt");
  });

  it("stops where a hook says no, in the hook's words, and pushes nothing", async () => {
    const { finish } = start();
    const hook = join(dir, ".git", "hooks", "pre-commit");
    await writeFile(hook, "#!/bin/sh\necho 'Lint failed in a.txt' >&2\nexit 1\n");
    await chmod(hook, 0o755);
    await save("a.txt", "b\n");
    await expect(finish.finish(REPO, "commit_push")).rejects.toThrow("Git didn't make the commit. Lint failed in a.txt");
    expect(there("rev-list", "--count", "main")).toBe("1");
  });

  it("never pushes over someone else's commits", async () => {
    const { finish } = start();
    const other = join(root, "other");
    execFileSync("git", ["clone", "-q", join(root, "ana", "site.git"), other]);
    await writeFile(join(other, "b.txt"), "b\n");
    for (const args of [["add", "-A"], ["-c", "user.name=B", "-c", "user.email=b@example.com", "commit", "-qm", "Theirs"], ["push", "-q"]]) execFileSync("git", ["-C", other, ...args], { stdio: "ignore" });
    await save("a.txt", "b\n");
    await expect(finish.finish(REPO, "commit_push")).rejects.toThrow("The work is committed here, but wasn't pushed. GitHub has newer changes, so bring those in first.");
    expect(there("log", "-1", "--format=%s", "main")).toBe("Theirs");
  });

  it("says the work is pushed when only the pull request failed, and goes on from there", async () => {
    const { finish, state, made } = start();
    await save("a.txt", "b\n");
    state.down = true;
    await expect(finish.finish(REPO, "pull_request")).rejects.toThrow("The work is pushed, but has no pull request yet. GitHub couldn't be reached.");
    state.down = false;
    expect((await finish.finish(REPO, "pull_request")).url).toBe("https://github.com/ana/site/pull/1");
    expect(made[0]).toMatchObject({ head: "update-a-txt", title: "Update a.txt" });
  });

  it("waits for a merge to be finished, and for a branch", async () => {
    const { finish } = start();
    git("switch", "-qc", "side");
    await save("a.txt", "side\n");
    git("commit", "-qam", "Side");
    git("switch", "-q", "main");
    await save("a.txt", "main\n");
    git("commit", "-qam", "Main");
    expect(() => git("merge", "side")).toThrow();
    await expect(finish.finish(REPO, "commit")).rejects.toThrow("Finish the merge first.");
    git("merge", "--abort");
    git("switch", "-q", "--detach");
    await expect(finish.finish(REPO, "commit")).rejects.toThrow(FinishError);
  });

  it("does one at a time in a folder", async () => {
    const { finish, made } = start();
    await save("a.txt", "b\n");
    const both = await Promise.allSettled([finish.finish(REPO, "pull_request"), finish.finish(REPO, "pull_request")]);
    expect(both.map((it) => it.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(made).toHaveLength(1);
  });

  it("writes a commit's words from its files", () => {
    expect(wordsForCommit([{ code: "A", path: "src/x.ts" }])).toBe("Add x.ts");
    expect(wordsForCommit([{ code: "D", path: "x.ts" }, { code: "D", path: "y.ts" }])).toBe("Remove x.ts and 1 more file");
    expect(wordsForCommit([{ code: "M", path: "x.ts" }, { code: "A", path: "y.ts" }, { code: "R100", path: "z.ts" }])).toBe("Update x.ts and 2 more files");
  });
});
