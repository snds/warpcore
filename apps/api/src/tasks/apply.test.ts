import { describe, expect, it } from "vitest";
import { ALL_LEFT_OUT, applyHunks, createApplier, createGitHub, GitHubError, githubRepo, heldBriefly, NO_SIGN_IN, NO_TOKEN, NOT_GITHUB, parsePatch, PatchError, profileFor } from "./apply";
import { fakeGitHub } from "./fake-github";

const TOKEN = "ghp_test_token_that_must_stay_on_the_server";
const README = "Hello World!\nSecond line\nThird line\n";
const CHANGE = [
  "diff --git a/README b/README",
  "index 980a0d5..1f2c3d4 100644",
  "--- a/README",
  "+++ b/README",
  "@@ -1,2 +1,2 @@",
  "-Hello World!",
  "+Hello Warpcore",
  " Second line",
  "diff --git a/hello.txt b/hello.txt",
  "new file mode 100644",
  "index 0000000..45b983b",
  "--- /dev/null",
  "+++ b/hello.txt",
  "@@ -0,0 +1 @@",
  "+hi",
  "",
].join("\n");

const task = (remote: string) => ({ id: "22222222-2222-4222-8222-222222222222", title: "Say hello", instructions: "Say hello", repoRemote: remote, repoBaseRef: "main" });

describe("context profiles", () => {
  it("lets personal owners push, and gives everyone else a pull request", () => {
    expect(profileFor({ owner: "snds", repo: "x" }, ["snds"])).toBe("personal-solo");
    expect(profileFor({ owner: "SNDS", repo: "x" }, ["snds"])).toBe("personal-solo");
    expect(profileFor({ owner: "cpes-software", repo: "x" }, ["snds"])).toBe("centric-engineering");
    expect(profileFor({ owner: "someone-new", repo: "x" }, ["snds"])).toBe("centric-engineering");
    expect(profileFor({ owner: "snds", repo: "x" }, [])).toBe("centric-engineering");
  });

  it("reads only GitHub https remotes", () => {
    expect(githubRepo("https://github.com/snds/warpcore.git")).toEqual({ owner: "snds", repo: "warpcore" });
    expect(githubRepo("https://github.com/snds/warpcore")).toEqual({ owner: "snds", repo: "warpcore" });
    expect(githubRepo("https://gitlab.com/snds/warpcore.git")).toBeNull();
    expect(githubRepo("https://github.com/snds/../evil")).toBeNull();
  });
});

describe("the diff", () => {
  it("applies changes, additions, deletions and renames where their context matches", () => {
    const [readme, hello] = parsePatch(CHANGE);
    expect(applyHunks(README, readme!)).toBe("Hello Warpcore\nSecond line\nThird line\n");
    expect(applyHunks(null, hello!)).toBe("hi\n");
    const [gone] = parsePatch("diff --git a/old b/old\ndeleted file mode 100644\n--- a/old\n+++ /dev/null\n@@ -1 +0,0 @@\n-x\n");
    expect(applyHunks("x\n", gone!)).toBeNull();
    const [moved] = parsePatch("diff --git a/a.txt b/b.txt\nsimilarity index 100%\nrename from a.txt\nrename to b.txt\n");
    expect(moved).toMatchObject({ change: "renamed", fromPath: "a.txt", path: "b.txt" });
    expect(applyHunks("same\n", moved!)).toBe("same\n");
  });

  it("keeps a file's missing last newline, or adds one when asked", () => {
    const [noEnd] = parsePatch("diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-one\n\\ No newline at end of file\n+two\n\\ No newline at end of file\n");
    expect(applyHunks("one", noEnd!)).toBe("two");
    const [addEnd] = parsePatch("diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-one\n\\ No newline at end of file\n+one\n");
    expect(applyHunks("one", addEnd!)).toBe("one\n");
  });

  it("refuses changes that no longer fit", () => {
    const [readme] = parsePatch(CHANGE);
    expect(() => applyHunks("Someone else's words\nSecond line\n", readme!)).toThrow(/moved on/);
  });

  it("refuses binary files, links, and paths outside the repo or in git's folder", () => {
    expect(() => parsePatch("diff --git a/img.png b/img.png\nnew file mode 100644\nBinary files /dev/null and b/img.png differ\n")).toThrow(/binary/);
    expect(() => parsePatch("diff --git a/link b/link\nnew file mode 120000\n--- /dev/null\n+++ b/link\n@@ -0,0 +1 @@\n+/etc/passwd\n")).toThrow(/ordinary files/);
    expect(() => parsePatch("diff --git a/.git/hooks/pre-commit b/.git/hooks/pre-commit\nnew file mode 100755\n--- /dev/null\n+++ b/.git/hooks/pre-commit\n@@ -0,0 +1 @@\n+evil\n")).toThrow(PatchError);
    expect(() => parsePatch("diff --git a/x b/../x\nnew file mode 100644\n--- /dev/null\n+++ b/../x\n@@ -0,0 +1 @@\n+x\n")).toThrow(PatchError);
    expect(() => parsePatch("not a diff")).toThrow(PatchError);
  });
});

describe("Accept, against a fake GitHub", () => {
  it("pushes a personal repo's changes to its branch, fast-forward only", async () => {
    const hub = fakeGitHub({ token: TOKEN, owner: "snds", repo: "hello", files: { README } });
    const applier = createApplier({ github: createGitHub({ token: TOKEN }, hub.fetchFn), personalOwners: ["snds"] });
    expect(applier.blockedFor(task("https://github.com/snds/hello.git"))).toBeNull();
    expect(applier.conductFor(task("https://github.com/snds/hello.git"))).toBe("push");
    const applied = await applier.apply(task("https://github.com/snds/hello.git"), CHANGE);
    expect(applied.how).toBe("push");
    expect(applied.url).toMatch(/^https:\/\/github\.com\/snds\/hello\/commit\/[0-9a-f]{40}$/);
    expect(hub.filesOn("main")).toEqual({ README: "Hello Warpcore\nSecond line\nThird line\n", "hello.txt": "hi\n" });
    expect(hub.filesOn("warpcore/task-22222222")).toEqual(hub.filesOn("main"));
    expect(hub.pulls).toHaveLength(0);
    // The token goes in the header only.
    expect(hub.seen.every((call) => !call.url.includes(TOKEN) && !call.body.includes(TOKEN))).toBe(true);
  });

  it("opens a pull request on a personal repo when that's what was asked for", async () => {
    const hub = fakeGitHub({ token: TOKEN, owner: "snds", repo: "hello", files: { README } });
    const applier = createApplier({ github: createGitHub({ token: TOKEN }, hub.fetchFn), personalOwners: ["snds"] });
    const applied = await applier.apply(task("https://github.com/snds/hello.git"), CHANGE, [], "pull_request");
    expect(applied.how).toBe("pull_request");
    expect(hub.filesOn("main")).toEqual({ README });
    expect(hub.pulls[0]).toMatchObject({ head: "warpcore/task-22222222", base: "main" });
  });

  it("opens a pull request instead when a personal branch has moved, and overwrites nothing", async () => {
    const hub = fakeGitHub({ token: TOKEN, owner: "snds", repo: "hello", files: { README, "other.txt": "a\n" } });
    const github = createGitHub({ token: TOKEN }, hub.fetchFn);
    // Moves between reading the head and pushing: someone else's commit lands while it applies.
    const moving = { ...github, createBranch: async (...args: Parameters<typeof github.createBranch>) => {
      await github.createBranch(...args);
      hub.commitElsewhere("main", "other.txt", "b\n");
    } };
    const racing = createApplier({ github: moving, personalOwners: ["snds"] });
    const applied = await racing.apply(task("https://github.com/snds/hello.git"), CHANGE);
    expect(applied.how).toBe("pull_request");
    expect(hub.filesOn("main")).toEqual({ README, "other.txt": "b\n" });
    expect(hub.pulls[0]).toMatchObject({ head: "warpcore/task-22222222", base: "main" });
  });

  it("gives anyone else's repo a branch and a pull request, and never touches its base branch", async () => {
    const hub = fakeGitHub({ token: TOKEN, owner: "cpes-software", repo: "ui", files: { README } });
    const applier = createApplier({ github: createGitHub({ token: TOKEN }, hub.fetchFn), personalOwners: ["snds"] });
    expect(applier.conductFor(task("https://github.com/cpes-software/ui.git"))).toBe("pull_request");
    const applied = await applier.apply(task("https://github.com/cpes-software/ui.git"), CHANGE);
    expect(applied).toEqual({ how: "pull_request", branch: "warpcore/task-22222222", url: "https://github.com/cpes-software/ui/pull/1" });
    expect(hub.filesOn("main")).toEqual({ README });
    expect(hub.seen.some((call) => call.method === "PATCH")).toBe(false);
    expect(hub.pulls[0]!.body).toContain("Review before merging");
  });

  it("lands only the files the person kept, and refuses to land none", async () => {
    const hub = fakeGitHub({ token: TOKEN, owner: "snds", repo: "hello", files: { README } });
    const applier = createApplier({ github: createGitHub({ token: TOKEN }, hub.fetchFn), personalOwners: ["snds"] });
    await expect(applier.apply(task("https://github.com/snds/hello.git"), CHANGE, ["README", "hello.txt"])).rejects.toThrow(ALL_LEFT_OUT);
    expect([...hub.refs.keys()]).toEqual(["main"]);
    await applier.apply(task("https://github.com/snds/hello.git"), CHANGE, ["README"]);
    expect(hub.filesOn("main")).toEqual({ README, "hello.txt": "hi\n" });
  });

  it("changes nothing when the diff no longer fits", async () => {
    const hub = fakeGitHub({ token: TOKEN, owner: "snds", repo: "hello", files: { README: "Rewritten\n" } });
    const applier = createApplier({ github: createGitHub({ token: TOKEN }, hub.fetchFn), personalOwners: ["snds"] });
    await expect(applier.apply(task("https://github.com/snds/hello.git"), CHANGE)).rejects.toThrow(/moved on/);
    expect([...hub.refs.keys()]).toEqual(["main"]);
  });

  it("says why it can't, without a token or off GitHub", async () => {
    const off = createApplier({ github: null, personalOwners: ["snds"] });
    expect(off.blockedFor(task("https://github.com/snds/hello.git"))).toBe(NO_TOKEN);
    await expect(off.apply(task("https://github.com/snds/hello.git"), CHANGE)).rejects.toThrow(NO_TOKEN);
    const on = createApplier({ github: createGitHub({ token: TOKEN }, fakeGitHub({ token: TOKEN, owner: "snds", repo: "hello", files: {} }).fetchFn), personalOwners: [] });
    expect(on.blockedFor(task("https://gitlab.com/snds/hello.git"))).toBe(NOT_GITHUB);
  });

  it("works as the account the task's chat has, and says why when that has to wait", async () => {
    const hub = fakeGitHub({ token: TOKEN, owner: "snds", repo: "hello", files: { README } });
    const asked: unknown[] = [];
    let wait = false;
    const applier = createApplier({
      github: createGitHub({ token: "somebody else's" }, hub.fetchFn),
      as: async (it, repo) => {
        asked.push([it.sessionId, repo.repo]);
        if (wait) throw new GitHubError(0, "bots can't change snds/hello.");
        return createGitHub({ token: TOKEN }, hub.fetchFn);
      },
      personalOwners: [],
    });
    const mine = { ...task("https://github.com/snds/hello.git"), sessionId: "chat-1" };
    expect((await applier.apply(mine, CHANGE)).how).toBe("pull_request");
    expect(asked).toEqual([["chat-1", "hello"]]);
    wait = true;
    await expect(applier.apply(mine, CHANGE)).rejects.toThrow("bots can't change snds/hello.");
  });

  it("names a refused token plainly", async () => {
    const hub = fakeGitHub({ token: TOKEN, owner: "snds", repo: "hello", files: { README } });
    const applier = createApplier({ github: createGitHub({ token: "wrong" }, hub.fetchFn), personalOwners: ["snds"] });
    await expect(applier.apply(task("https://github.com/snds/hello.git"), CHANGE)).rejects.toThrow("GitHub refused Warpcore's sign-in for this repo.");
  });

  it("uses the sign-in this computer has for the repo, asked for once, and looks again when there was none", async () => {
    const hub = fakeGitHub({ token: TOKEN, owner: "snds", repo: "hello", files: { README } });
    const asked: string[] = [];
    let mine: string | null = null;
    const token = heldBriefly(async (repo) => (asked.push(repo), mine));
    const applier = createApplier({ github: createGitHub({ token }, hub.fetchFn), personalOwners: [] });
    await expect(applier.apply(task("https://github.com/snds/hello.git"), CHANGE)).rejects.toThrow(NO_SIGN_IN);
    mine = TOKEN;
    const landed = await applier.apply(task("https://github.com/snds/hello.git"), CHANGE);
    expect(JSON.stringify(landed)).toContain("/pull/");
    expect(asked).toEqual(["snds/hello", "snds/hello"]);
  });
});
