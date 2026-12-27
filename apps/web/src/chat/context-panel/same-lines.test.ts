import { describe, expect, it } from "vitest";
import type { LineNote } from "@warpcore/contracts";
import { parseUnifiedDiff } from "@unicron/ui";
import { inFolder } from "./files-tab";
import { lineFor, plainLines, withSame } from "./same-lines";

const before = Array.from({ length: 12 }, (_, at) => `line ${at + 1}`).join("\n") + "\n";
const lines = parseUnifiedDiff(["diff --git a/a.ts b/a.ts", "--- a/a.ts", "+++ b/a.ts", "@@ -5,3 +5,4 @@", " line 5", "-line 6", "+line six", "+line six and a half", " line 7"].join("\n"))[0]!.lines;
const note = (over: Partial<LineNote>): LineNote => ({ taskId: "11111111-1111-4111-8111-111111111111", path: "a.ts", line: 6, side: "new", code: "line six", ...over });

describe("a changed file with what stayed the same", () => {
  it("holds every line once, with both numbers right before and after the change", () => {
    const whole = withSame(lines, before, "all");
    const same = whole.filter((it) => it.kind === "context");
    expect(same.map((it) => it.text)).toEqual(["line 1", "line 2", "line 3", "line 4", "line 5", "line 7", "line 8", "line 9", "line 10", "line 11", "line 12"]);
    expect(same.at(-1)).toMatchObject({ oldNumber: 12, newNumber: 13 });
    expect(whole.filter((it) => it.kind !== "context")).toHaveLength(3);
  });

  it("changes nothing when no part was asked for", () => {
    expect(withSame(lines, before, new Set())).toEqual(lines);
  });
});

describe("the line a word was about", () => {
  it("is found again after it moved, and lost once it's gone", () => {
    expect(lineFor(lines, note({}))?.text).toBe("line six");
    expect(lineFor(lines, note({ line: 40 }))?.text).toBe("line six");
    expect(lineFor(lines, note({ side: "old", code: "line 6" }))?.kind).toBe("removed");
  });
});

describe("a file as it is", () => {
  it("numbers its lines, and leaves out the empty one after the last", () => {
    expect(plainLines("a\nb\n").map((it) => [it.newNumber, it.text])).toEqual([[1, "a"], [2, "b"]]);
  });
});

describe("a folder", () => {
  it("lists its own folders and files, by name", () => {
    const files = ["README.md", "src/b.ts", "src/a.ts", "src/ui/x.ts", "srcs/no.ts"];
    expect(inFolder(files, "")).toEqual({ folders: ["src", "srcs"], files: ["README.md"] });
    expect(inFolder(files, "src")).toEqual({ folders: ["src/ui"], files: ["src/a.ts", "src/b.ts"] });
  });
});
