import { describe, expect, it } from "vitest";
import { lineDiff } from "./line-diff";

const marks = (before: string, after: string) => lineDiff(before, after).map((l) => `${l.kind === "added" ? "+" : l.kind === "removed" ? "-" : l.kind === "hunk" ? "@" : " "}${l.kind === "hunk" ? "" : l.text}`);

describe("what changed in a doc, line by line", () => {
  it("gives nothing for the same text", () => {
    expect(lineDiff("One\nTwo", "One\nTwo")).toEqual([]);
  });

  it("shows a changed line as removed then added, with the lines around it", () => {
    expect(marks("One\nTwo\nThree", "One\nTwo, edited\nThree")).toEqual(["@", " One", "-Two", "+Two, edited", " Three"]);
  });

  it("counts everything as added in a doc that was empty", () => {
    expect(marks("", "First\nSecond")).toEqual(["@", "+First", "+Second"]);
  });

  it("keeps three unchanged lines either side, and folds the rest", () => {
    const before = Array.from({ length: 20 }, (_, i) => `Line ${i + 1}`);
    const after = [...before];
    after[1] = "Line 2, edited";
    after[17] = "Line 18, edited";
    const lines = lineDiff(before.join("\n"), after.join("\n"));
    expect(lines.filter((l) => l.kind === "hunk").map((l) => l.text)).toEqual(["@@ -1,5 +1,5 @@", "@@ -15,6 +15,6 @@"]);
    expect(lines.find((l) => l.kind === "added")).toMatchObject({ text: "Line 2, edited", newNumber: 2 });
  });
});
