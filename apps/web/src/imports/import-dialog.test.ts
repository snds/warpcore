import { describe, expect, it } from "vitest";
import type { ImportPreviewProject } from "@warpcore/contracts";
import { firstChoice, planFor } from "./import-dialog";

const base: ImportPreviewProject = { sourceId: "p", name: "P", description: "", chats: 1, newChats: 1, artifacts: 0, files: 0, hasInstructions: false, updatedAt: null, work: { guess: "unclear", why: "" }, match: null };
const match = (partition: "personal" | "work", imported = false) => ({ projectId: "11111111-1111-4111-8111-111111111111", name: "Here", partition, imported });

describe("where an imported project goes first (decision 3)", () => {
  it("skips an unclear one, sends work to the Work space, and personal to a project", () => {
    expect(firstChoice(base)).toBe("skip");
    expect(firstChoice({ ...base, work: { guess: "work", why: "" } })).toBe("work");
    expect(firstChoice({ ...base, work: { guess: "personal", why: "" } })).toBe("personal");
    expect(firstChoice({ ...base, work: { guess: "personal", why: "" }, match: match("personal") })).toBe("into");
    // Back where it went last time, whatever the guess.
    expect(firstChoice({ ...base, match: match("work", true) })).toBe("into");
  });

  it("makes the plan, keeping a project's own side of the line", () => {
    const projects = [base, { ...base, sourceId: "q", match: match("work") }, { ...base, sourceId: "r" }];
    expect(planFor(projects, { p: "work", q: "into", r: "skip" })).toEqual([
      { sourceId: "p", to: "new", partition: "work" },
      { sourceId: "q", to: { projectId: match("work").projectId }, partition: "work" },
      { sourceId: "r", to: "skip", partition: "personal" },
    ]);
  });
});

describe("suggested projects the person approves (decision 9)", () => {
  it("brings in only approved groups, into the project they named when it's here", async () => {
    const { groupsFor } = await import("./import-dialog");
    const id = "22222222-2222-4222-8222-222222222222";
    const suggestions = [
      { name: "Cooking", chats: ["a"], into: null },
      { name: "Warpcore bits", chats: ["b"], into: "Warpcore" },
      { name: "Gone", chats: ["c"], into: "Nowhere" },
      { name: "Unasked", chats: ["d"], into: null },
    ];
    const idOf = (n: string) => (n === "Warpcore" ? id : null);
    expect(groupsFor(suggestions, { Cooking: "new", "Warpcore bits": "into", Gone: "into" }, idOf)).toEqual([
      { name: "Cooking", chats: ["a"], to: "new" },
      { name: "Warpcore bits", chats: ["b"], to: { projectId: id } },
      { name: "Gone", chats: ["c"], to: "new" },
    ]);
  });
});
