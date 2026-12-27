import { describe, expect, it } from "vitest";
import { BrainError, type BrainNote } from "./brain";
import { fixedName, renameNote } from "./note-rename";

const note = (path: string, text = ""): BrainNote => ({ itemId: `n:${path}`, projectId: null, kind: "note", path, text, version: 1, hash: "h" });
const after = (notes: BrainNote[], from: string, to: string) => Object.fromEntries(renameNote(notes, `n:${from}`, to).notes.map((n) => [n.path, n.after]));
const refusal = (notes: BrainNote[], from: string, to: string) => {
  try {
    renameNote(notes, `n:${from}`, to);
  } catch (err) {
    return (err as BrainError).code;
  }
};

/** The same cases as Synapse's rename tests, so the two can't drift apart unseen. */
describe("renaming a note", () => {
  it("rewrites each link in its own style, and nothing else", () => {
    const home = note("home.md", "[[plan]] [[plan#Next|the plan]] [[notes/plan]] [[notes/plan.md#^b1]] ![[plan]] `[[plan]]`\n| [[plan\\|x]] |\n[a](notes/plan.md#next) [b](./notes/plan.md) [c](https://x.dev/notes/plan.md)");
    const plan = renameNote([note("notes/plan.md", "# Plan"), home, note("other.md", "[[home]]")], "n:notes/plan.md", "work/road map.md");
    expect(plan.notes.map((n) => n.path)).toEqual(["notes/plan.md", "home.md"]);
    expect(plan.links).toBe(8);
    expect(plan.notes[1]!.after).toBe(
      "[[road map]] [[road map#Next|the plan]] [[work/road map]] [[work/road map.md#^b1]] ![[road map]] `[[plan]]`\n| [[road map\\|x]] |\n[a](work/road%20map.md#next) [b](./work/road%20map.md) [c](https://x.dev/notes/plan.md)",
    );
  });

  it("leaves a link that still gets there: an alias, or a name that didn't change", () => {
    expect(after([note("a/plan.md", "---\naliases: [scheme]\n---\n"), note("x.md", "[[scheme]] [[plan]]")], "a/plan.md", "b/plan.md")).toEqual({ "a/plan.md": "---\naliases: [scheme]\n---\n" });
  });

  it("keeps a moved note's own relative addresses, pictures too", () => {
    expect(after([note("a/plan.md", "[n](next.md) ![p](img/p.png) [r](/a/next.md) [self](plan.md)"), note("a/next.md")], "a/plan.md", "b/c/plan.md")["a/plan.md"]).toBe("[n](../../a/next.md) ![p](../../a/img/p.png) [r](/a/next.md) [self](plan.md)");
  });

  it("writes links to a note by path once its name is shared", () => {
    expect(after([note("a/one.md"), note("b/two.md"), note("x.md", "[[one]] [[two]]")], "a/one.md", "c/two.md")["x.md"]).toBe("[[c/two]] [[b/two]]");
  });

  it("leaves broken and ambiguous links as they are", () => {
    expect(after([note("a/one.md"), note("a/twin.md"), note("b/twin.md"), note("x.md", "[[gone]] [[twin]]")], "a/one.md", "a/two.md")).toEqual({ "a/one.md": "" });
  });

  it("refuses names it can't keep", () => {
    const notes = [note("a/one.md"), note("a/two.md"), note("s/x/SKILL.md")];
    expect(["a/two.md", "a/Two.md"].map((to) => refusal(notes, "a/one.md", to))).toEqual(["taken", "taken"]);
    expect(["a/one.md", "a/one", "a/[x].md", "a/x#y.md", "../x.md", ".x/y.md", "a//b.md", "s/SKILL.md"].map((to) => refusal(notes, "a/one.md", to))).toEqual(Array(8).fill("bad_path"));
    expect(refusal(notes, "s/x/SKILL.md", "s/y.md")).toBe("bad_path");
    expect(refusal(notes, "gone.md", "x.md")).toBe("not_found");
    expect(fixedName("07-projects/x/SESSION-STATE.md")).toBe(true);
  });
});
