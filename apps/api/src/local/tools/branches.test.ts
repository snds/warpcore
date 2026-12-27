import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { branchesHere, branchesOnGitHub, pullStanding, putTogether } from "./branches";

let dir: string;
beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), "warpcore-branches-"))));
afterEach(() => rm(dir, { recursive: true, force: true }));
const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=a", "-c", "user.email=a@b.c", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" });
const read = async (args: string[]) => ({ ok: true, out: git(...args) });
const commit = async (name: string) => {
  await writeFile(join(dir, name), name);
  git("add", name);
  git("commit", "-qm", name);
};
const states = (it: { branches: { name: string; state: string }[] }) => Object.fromEntries(it.branches.map((b) => [b.name, b.state]));

const pull = (over: object = {}) => ({ number: 7, title: "Labels", url: "https://github.com/ana/site/pull/7", state: "OPEN", isDraft: false, mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", headRefName: "labels", isCrossRepository: false, closedAt: null, updatedAt: "2026-12-01T00:00:00Z", commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] }, ...over });
const github = (names: string[], pulls: object[]) =>
  vi.fn<typeof fetch>(async () => Response.json({ data: { repository: { defaultBranchRef: { name: "main" }, refs: { nodes: names.map((name) => ({ name, target: { committedDate: "2026-12-01T00:00:00Z" } })) }, pullRequests: { nodes: pulls } } } }));

describe("a repo's branches", () => {
  it("reads the copy here: what's unsaved, not pushed, behind, or only on GitHub", async () => {
    git("init", "-qb", "main");
    git("remote", "add", "origin", "https://github.com/ana/site.git");
    await commit("a");
    await commit("b");
    const [head, first] = [git("rev-parse", "HEAD").trim(), git("rev-parse", "HEAD~1").trim()];
    for (const name of ["main", "old", "theirs"]) git("update-ref", `refs/remotes/origin/${name}`, head);
    git("branch", "old", first);
    git("branch", "--set-upstream-to=origin/old", "old");
    git("branch", "mine");
    git("switch", "-qc", "labels");
    await writeFile(join(dir, "a"), "changed");
    const here = await branchesHere(read);
    const it = putTogether("ana/site", "main", here, null);
    expect(it).toMatchObject({ main: "main", asked: false });
    expect(it.branches[0]!.name).toBe("main");
    expect(states(it)).toEqual({ main: "main", labels: "changed", mine: "unpushed", old: "behind", theirs: "branch" });
    // GitHub knows better than this computer's last look at it.
    const there = await branchesOnGitHub("ana/site", "t", github(["main", "old", "labels"], [pull()]));
    expect(states(putTogether("ana/site", "main", here, there))).toEqual({ main: "main", labels: "ready", mine: "unpushed", old: "behind" });
  });

  it("says what's most in a pull request's way", () => {
    const at = (over: object) => pullStanding({ state: "OPEN", isDraft: false, mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", checks: null, ...over });
    expect(at({ mergeable: "CONFLICTING", checks: "FAILURE" })).toBe("conflict");
    expect(at({ checks: "FAILURE", isDraft: true })).toBe("failed");
    expect(at({ checks: "PENDING" })).toBe("checks");
    expect(at({ isDraft: true })).toBe("draft");
    expect(at({})).toBe("ready");
    expect(at({ mergeStateStatus: "BLOCKED" })).toBe("open");
    expect(at({ state: "MERGED" })).toBe("merged");
  });

  it("asks GitHub once, leaves forks out, and an open pull request wins over an ended one", async () => {
    const fetchFn = github(["main", "labels", "fix"], [pull({ number: 9, state: "CLOSED", closedAt: "2026-12-02T00:00:00Z" }), pull({ isDraft: true }), pull({ headRefName: "fix", isCrossRepository: true })]);
    const it = putTogether("ana/site", "master", null, await branchesOnGitHub("ana/site", "t", fetchFn));
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(states(it)).toEqual({ main: "main", labels: "draft", fix: "branch" });
    expect(it.branches.find((b) => b.name === "labels")!.pull).toMatchObject({ number: 7 });
  });

  it("still lists what's here when GitHub doesn't answer, and main when nothing does", async () => {
    expect(await branchesOnGitHub("ana/site", "t", vi.fn<typeof fetch>(async () => new Response("", { status: 502 })))).toBeNull();
    expect(putTogether("ana/site", "main", null, null)).toEqual({ repo: "ana/site", main: "main", asked: false, branches: [{ name: "main", state: "main", ahead: 0, behind: 0, pull: null }] });
  });
});
