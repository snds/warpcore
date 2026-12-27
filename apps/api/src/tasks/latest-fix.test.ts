import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyHunks, parsePatch } from "./apply";
import { latestFix, lineEdits } from "./latest-fix";

const lines = (n: number, change: Record<number, string> = {}) => Array.from({ length: n }, (_, i) => change[i + 1] ?? `line ${i + 1}`).join("\n") + "\n";

/** git's own diff, as an agent's changes come. */
function gitDiff(path: string, before: string, after: string) {
  const dir = mkdtempSync(join(tmpdir(), "latest-fix-"));
  try {
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, encoding: "utf8" });
    git("init", "-q");
    writeFileSync(join(dir, path), before);
    git("add", ".");
    git("commit", "-qm", "x");
    writeFileSync(join(dir, path), after);
    return git("diff");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("what the latest fix changed", () => {
  it("shows only what's new since the changes before it", async () => {
    const base = lines(40);
    const first = lines(40, { 5: "five", 30: "thirty" });
    const second = lines(40, { 5: "five", 30: "thirty again" });
    const diff = (await latestFix(gitDiff("a.txt", base, first), gitDiff("a.txt", base, second), async () => base))!;
    expect(diff).toContain("-thirty\n+thirty again");
    expect(diff).not.toContain("five");
    // It fits where it says: put on the first changes, it gives the second.
    expect(applyHunks(first, parsePatch(diff)[0]!)).toBe(second);
  });

  it("keeps far-apart changes in parts of their own, each at its place", async () => {
    const base = lines(60);
    const first = lines(60, { 2: "two" });
    const second = lines(60, { 3: "three", 20: "twenty\nand more", 55: "fifty-five" });
    const diff = (await latestFix(gitDiff("a.txt", base, first), gitDiff("a.txt", base, second), async () => base))!;
    expect(diff.match(/^@@/gm)).toHaveLength(3);
    expect(applyHunks(first, parsePatch(diff)[0]!)).toBe(second);
  });

  it("says a file it added is new, and one it put back is as it was", async () => {
    const added = "diff --git a/new.txt b/new.txt\nnew file mode 100644\n--- /dev/null\n+++ b/new.txt\n@@ -0,0 +1 @@\n+hello\n";
    const base = lines(5);
    const change = gitDiff("a.txt", base, lines(5, { 1: "one" }));
    const diff = (await latestFix(change, added, async () => base))!;
    expect(parsePatch(diff).map((it) => [it.path, it.change])).toEqual([["new.txt", "added"], ["a.txt", "modified"]]);
    expect(diff).toContain("-one\n+line 1");
  });

  it("is unknown when a file can't be read or no longer fits", async () => {
    const [base, one, two] = [lines(9), lines(9, { 1: "one" }), lines(9, { 1: "uno" })];
    const [a, b] = [gitDiff("a.txt", base, one), gitDiff("a.txt", base, two)];
    expect(await latestFix(a, b, async () => null)).toBeNull();
    expect(await latestFix(a, b, async () => "something else\n")).toBeNull();
    expect(await latestFix(a, a, async () => base)).toBeNull();
  });

  it("finds a shortest edit whatever the lines", () => {
    let seed = 7;
    const next = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let round = 0; round < 200; round++) {
      const [a, b] = [0, 0].map(() => Array.from({ length: next(12) }, () => "abc"[next(3)]!));
      const edits = lineEdits(a!, b!)!;
      expect(edits.filter((it) => it.kind !== "+").map((it) => it.text)).toEqual(a);
      expect(edits.filter((it) => it.kind !== "-").map((it) => it.text)).toEqual(b);
    }
  });
});
