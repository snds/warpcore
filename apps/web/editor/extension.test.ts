import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

type Hunk = { start: number; old: string[]; now: string[] };
type File = { path: string; was: string; state: string; hunks: Hunk[]; whole: boolean };
const { filesOf, before, lineOf } = createRequire(import.meta.url)("./extension.cjs") as {
  filesOf: (diff: string) => File[];
  before: (text: string, hunks: Hunk[]) => string | null;
  lineOf: (lines: string[], comment: { line: number; code: string }) => number;
};

const DIFF = `diff --git a/a.ts b/a.ts
index 1..2 100644
--- a/a.ts
+++ b/a.ts
@@ -1,3 +1,4 @@
 one
-two
+2
+and a half
 three
@@ -9,2 +10,1 @@ function x() {
 nine
--- ten
diff --git "a/caf\\303\\251 x.ts" "b/caf\\303\\251 x.ts"
new file mode 100644
--- /dev/null
+++ "b/caf\\303\\251 x.ts"\t
@@ -0,0 +1 @@
+hi
\\ No newline at end of file
diff --git a/gone.ts b/gone.ts
deleted file mode 100644
--- a/gone.ts
+++ /dev/null
@@ -1,2 +0,0 @@
-was
-here
diff --git a/old.ts b/new.ts
similarity index 100%
rename from old.ts
rename to new.ts
diff --git a/pic.png b/pic.png
index 1..2 100644
--- a/pic.png
+++ b/pic.png
Binary files a/pic.png and b/pic.png differ
`;

describe("what changed", () => {
  const files = filesOf(DIFF);
  it("names each file and what happened to it", () => {
    expect(files.map(({ path, was, state, whole }) => [path, was, state, whole])).toEqual([
      ["a.ts", "a.ts", "modified", true],
      ["café x.ts", "", "added", true],
      ["gone.ts", "gone.ts", "deleted", true],
      ["new.ts", "old.ts", "renamed", true],
      ["pic.png", "pic.png", "modified", false],
    ]);
  });
  it("gives a file as it was, a line that looks like a heading included", () => {
    const now = ["one", "2", "and a half", "three", "4", "5", "6", "7", "8", "nine", ""];
    const was = ["one", "two", "three", "4", "5", "6", "7", "8", "nine", "-- ten", ""];
    expect(before(now.join("\n"), files[0]!.hunks)).toBe(was.join("\n"));
    expect(before(now.join("\r\n"), files[0]!.hunks)).toBe(was.join("\r\n"));
    expect(before("", files[2]!.hunks)).toBe("was\nhere\n");
  });
  it("says so when the file moved on since", () => {
    expect(before("something\nelse\n", files[0]!.hunks)).toBeNull();
  });
});

describe("where a comment is", () => {
  it("follows its line, and stays by its number when it can't tell", () => {
    expect(lineOf(["a", "b"], { line: 2, code: "b" })).toBe(1);
    expect(lineOf(["new", "a", "b"], { line: 2, code: "b" })).toBe(2);
    expect(lineOf(["b", "x", "b"], { line: 2, code: "b" })).toBe(1);
    expect(lineOf(["a"], { line: 9, code: "gone" })).toBe(0);
    expect(lineOf([""], { line: 1, code: "gone" })).toBe(0);
  });
});
