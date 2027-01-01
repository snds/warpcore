import { combineOf, combineRequest, combineTitle } from "@warpcore/contracts";
import { describe, expect, it } from "vitest";
import { createApplier, createGitHub, parsePatch } from "./apply";
import { changeCombined, combineBrief, NOTE, readCombined } from "./combine";
import { addFile, reversed } from "./edit-line";
import { fakeGitHub } from "./fake-github";

const A = "---\nname: release-notes\ndescription: Notes.\n---\n# Release notes\n\n- Put the biggest change first.\n- One line for each change.\n- Check spelling before you share it\n";
const B = "---\nname: changelog-writer\ndescription: Log.\n---\n# Changelog\n\n- Group changes under New.\n- Newest change first\n- Also save a copy to CHANGES.txt\n- Nobody mentioned this\n";
const NEW = "---\nname: release-notes\ndescription: Notes and logs.\n---\n# Release notes\n\n- Put the biggest change first.\n- One line for each change.\n- Group changes under New.\n- Read it out loud, and check the spelling.\n";
const WHY = `## release-notes\n- Check spelling before you share it\n  - Still covered\n## changelog-writer\n- Newest change first\n  - You chose: Put the biggest change first.\n- Also save a copy to CHANGES.txt\n  - The file it names is gone\n`;
const [PA, PB] = ["03-skills/release-notes/SKILL.md", "03-skills/changelog-writer/SKILL.md"];
const SKILLS = ["release-notes", "changelog-writer"];
const files: Record<string, string> = { [PA]: A, [PB]: B };
const read = async (path: string) => files[path] ?? null;
const whole = (text: string, mark: string) => text.trimEnd().split("\n").map((it) => mark + it).join("\n");
const count = (text: string) => text.trimEnd().split("\n").length;
const edit = `diff --git a/${PA} b/${PA}\n--- a/${PA}\n+++ b/${PA}\n@@ -1,${count(A)} +1,${count(NEW)} @@\n${whole(A, "-")}\n${whole(NEW, "+")}\n`;
const moved = `diff --git a/${PB} b/_archive/skills/changelog-writer/SKILL.md\nsimilarity index 100%\nrename from ${PB}\nrename to _archive/skills/changelog-writer/SKILL.md\n`;
const DIFF = addFile(addFile(edit + moved, "_archive/skills/release-notes/SKILL.md", A), `_archive/skills/changelog-writer/${NOTE}`, WHY);
const left = async (diff: string) => (await readCombined(SKILLS, diff, read))!.originals.map((it) => it.left.map((line) => [line.text, line.why, line.kind, line.back]));

describe("combining two skills", () => {
  it("reads a request back from its message, and nothing else as one", () => {
    const text = combineRequest("Make them one.", SKILLS);
    expect(combineOf(text)).toEqual({ words: "Make them one.", skills: SKILLS });
    expect(combineOf(`${text}\n\n${combineBrief(SKILLS)}`)?.skills).toEqual(SKILLS);
    expect(combineOf("Skills to combine: one")).toBeNull();
    expect(combineOf("Skills to combine: a b, ../c")).toBeNull();
    expect(combineTitle(SKILLS)).toBe("One skill from Release notes and Changelog writer");
  });

  it("says every line each one lost, with the agent's reason or none", async () => {
    expect(await left(DIFF)).toEqual([
      [["Check spelling before you share it", "Still covered", "same", false]],
      [["Newest change first", "You chose: Put the biggest change first.", "chosen", false], ["Also save a copy to CHANGES.txt", "The file it names is gone", "other", false], ["Nobody mentioned this", null, "other", false]],
    ]);
    const it_ = (await readCombined(SKILLS, DIFF, read))!;
    expect(it_).toMatchObject({ name: "release-notes", path: PA, kept: 4 });
    expect(it_.originals.map((it) => it.away)).toEqual([true, true]);
    expect(it_.lines.find((it) => it.text.startsWith("Put the biggest"))).toMatchObject({ from: ["release-notes"], chosen: true });
    expect(it_.lines.find((it) => it.text.startsWith("Read it"))).toMatchObject({ from: [], chosen: false });
  });

  it("puts a line back where it was, and leaves it out again", async () => {
    const ask = { skill: "changelog-writer", text: "Also save a copy to CHANGES.txt" };
    const back = await changeCombined(SKILLS, DIFF, read, { ...ask, back: true });
    expect(back.files[0]!.after).toContain("- Group changes under New.\n- Also save a copy to CHANGES.txt\n");
    expect((await left(back.diff))[1]![1]).toEqual(["Also save a copy to CHANGES.txt", "Put back", "other", true]);
    await expect(changeCombined(SKILLS, back.diff, read, { ...ask, back: true })).rejects.toThrow("has changed since");
    const out = await changeCombined(SKILLS, back.diff, read, { ...ask, back: false });
    expect(out.files[0]!.after).toBe(NEW);
    expect((await left(out.diff))[1]![1]).toEqual(["Also save a copy to CHANGES.txt", "You left it out", "other", false]);
  });

  it("swaps two rules that disagree", async () => {
    const it_ = await changeCombined(SKILLS, DIFF, read, { skill: "changelog-writer", text: "Newest change first", back: true });
    expect(it_.files[0]!.after).toContain("# Release notes\n\n- Newest change first\n- One line");
    expect((await left(it_.diff))[0]).toContainEqual(["Put the biggest change first.", "You chose: Newest change first", "chosen", false]);
    expect((await left(it_.diff))[1]!.map(([text]) => text)).not.toContain("Newest change first");
  });

  it("works with no note, and for a skill that was deleted", async () => {
    const gone = `${edit}diff --git a/${PB} b/${PB}\ndeleted file mode 100644\n--- a/${PB}\n+++ /dev/null\n@@ -1,${count(B)} +0,0 @@\n${whole(B, "-")}\n`;
    const it_ = (await readCombined(SKILLS, gone, async (path) => (path === PB ? null : read(path))))!;
    expect(it_.originals[1]!.left.map((line) => line.why)).toEqual([null, null, null]);
    const back = await changeCombined(SKILLS, gone, read, { skill: "changelog-writer", text: "Newest change first", back: true });
    expect(parsePatch(back.diff).at(-1)!.path).toBe(`_archive/skills/changelog-writer/${NOTE}`);
  });

  it("undoes exactly, and refuses once a file has changed", async () => {
    const hub = fakeGitHub({ token: "t", owner: "snds", repo: "w", files });
    const applier = createApplier({ github: createGitHub({ token: "t" }, hub.fetchFn), personalOwners: ["snds"] });
    const task = { id: "12345678-x", title: "One skill", instructions: "", repoRemote: "https://github.com/snds/w", repoBaseRef: "main" };
    await applier.apply(task, DIFF);
    expect(hub.filesOn("main")).not.toHaveProperty([PB]);
    await applier.apply({ ...task, branch: "warpcore/undo-1" }, reversed(DIFF));
    expect(hub.filesOn("main")).toEqual(files);
    await expect(applier.apply({ ...task, branch: "warpcore/undo-2" }, reversed(DIFF))).rejects.toThrow();
    expect(reversed(reversed(DIFF))).toBe(DIFF);
  });
});
