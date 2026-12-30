import { describe, expect, it } from "vitest";
import { inFiles, isPolish, polish, readFixes, sameWork } from "./polish";

const small = (path: string, was: string, now: string) => isPolish({ path, was, now });

describe("what the Checker may fix itself", () => {
  it("takes spacing, a color, and wording", () => {
    expect(small("a.css", "color: red;", "color: var(--text);")).toBe(true);
    expect(small("a.css", "margin-top: 7px;", "margin-top: 8px;")).toBe(true);
    expect(small("a.tsx", "<p>Teh notes</p>", "<p>The notes</p>")).toBe(true);
    expect(small("a.tsx", "Save teh note</Button>", "Save the note</Button>")).toBe(true);
    expect(small("docs/a.md", "- Open teh [notes](/notes).", "- Open the [notes](/notes).")).toBe(true);
  });

  it("takes nothing that changes how it works, a fact, or what agents are told", () => {
    for (const [path, was, now] of [
      ["a.css", "display: none;", "display: block;"],
      ["a.css", "color: red;", "margin: 0;"],
      ["a.css", "color: red;", "color: red; display: none;"],
      ["a.css", "background-color: red;", "background-color: url(https://x.example);"],
      ["a.css", ":root { --gap: 4px;", ":root { --gap: 8px;"],
      ["a.tsx", "if (a > limit) return;", "if (a > most) return;"],
      ["a.tsx", '<p id="a">Notes</p>', '<p id="b">Notes</p>'],
      ["a.tsx", "<p>Notes</p>", "<p>{secret}</p>"],
      ["a.tsx", "<p>Wait 5 minutes</p>", "<p>Wait 6 minutes</p>"],
      ["a.html", "<script>go</script>", "<script>stop</script>"],
      ["a.ts", 'const name = "teh";', 'const name = "the";'],
      ["a.md", "See [notes](/notes)", "See [notes](https://x.example)"],
      ["a.md", "Run `teh`", "Run `the`"],
      ["a.md", "Notes", "<img src=x>"],
      ["requirements.txt", "requets", "requests"],
      ["AGENTS.md", "Never push", "Always push"],
      ["skills/a/SKILL.md", "Never push", "Always push"],
      [".claude/a.md", "Never push", "Always push"],
      ["docs/a.md", "Teh", "The\nrest"],
    ] as const) expect([path, was, now, small(path, was, now)]).toEqual([path, was, now, false]);
  });

  it("reads the fixes apart from its other words", () => {
    expect(readFixes("Nice.\nPOLISH: a typo\nCHANGE `a.md`\n- Teh notes\n+ The notes\nCHANGE b.md\nno lines")).toEqual({ words: "Nice.\nno lines", fixes: [{ path: "a.md", was: "Teh notes", now: "The notes" }] });
  });
});

describe("putting the fixes in", () => {
  const DIFF = "diff --git a/a.md b/a.md\nindex 1..2 100644\n--- a/a.md\n+++ b/a.md\n@@ -1,2 +1,3 @@\n one\n-two\n+Teh notes\n+Same\n@@ -9,1 +10,3 @@\n nine\n+  Teh end\n+Same\n";
  const [notes, end] = [{ path: "a.md", was: "Teh notes", now: "The $& notes" }, { path: "a.md", was: "Teh end", now: "The end" }];

  it("changes only a line the maker added, and only when there's one like it", () => {
    const { diff, fixed } = polish(DIFF, [notes, end, { path: "a.md", was: "Same", now: "Other" }, { path: "a.md", was: "one", now: "ones" }, { path: "b.md", was: "a", now: "b" }]);
    expect(fixed).toEqual([notes, end]);
    expect(diff).toBe(DIFF.replace("Teh notes", () => "The $& notes").replace("  Teh end", "  The end"));
  });

  it("changes the same lines in the file", () => {
    const file = "one\nTeh notes\nSame\n3\n4\n5\n6\n7\n8\nnine\n  Teh end\nSame\n";
    const [it_] = inFiles(DIFF, [notes, end]);
    expect(it_!.edit(file)).toBe(file.replace("Teh notes", () => "The $& notes").replace("Teh end", "The end"));
    expect(it_!.edit(`more\n${file}`)).toBeNull();
  });

  it("knows the same work under another name from git", () => {
    expect(sameWork(DIFF, DIFF.replace("index 1..2", "index 1..3"))).toBe(true);
    expect(sameWork(DIFF, DIFF.replace("Same", "Other"))).toBe(false);
  });
});
