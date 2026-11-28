import { describe, expect, it } from "vitest";
import { greeting, summaryLine } from "./home";
import { boardGroupOf, inBoardProject, NO_PROJECT } from "./home-board";
import { projectState } from "./project-rows";
import { greetingNameFrom } from "../shell/projects";

describe("Home's words", () => {
  it("greets by the device's hour", () => {
    expect(greeting(new Date(2026, 10, 24, 8))).toBe("Good morning");
    expect(greeting(new Date(2026, 10, 24, 13))).toBe("Good afternoon");
    expect(greeting(new Date(2026, 10, 24, 19))).toBe("Good evening");
  });

  it("greets by a first name only when the address holds one", () => {
    expect(greetingNameFrom("dana.lee@example.com")).toBe("Dana");
    expect(greetingNameFrom("hello@example.com")).toBeUndefined();
    expect(greetingNameFrom("info@example.com")).toBeUndefined();
    expect(greetingNameFrom(null)).toBeUndefined();
  });

  it("says what needs the person and what runs, leaving out what's none", () => {
    expect(summaryLine(2, 3)).toBe("2 things need you. 3 tasks are running.");
    expect(summaryLine(1, 0)).toBe("1 thing needs you.");
    expect(summaryLine(0, 1)).toBe("1 task is running.");
    expect(summaryLine(0, 0)).toBe("Nothing needs you.");
  });

  it("puts a project's state in a few words", () => {
    expect(projectState(1, 2)).toBe("1 waiting · 2 running");
    expect(projectState(0, 1)).toBe("1 running");
    expect(projectState(0, 0)).toBe("Quiet");
  });
});

describe("Home's board (TH.4)", () => {
  const q = { kind: "question" } as const;
  const p = { kind: "proposal" } as const;
  it("puts a change to look over in To review, any other wait in Needs you", () => {
    expect(boardGroupOf({ state: "needs_you", waiting: p } as never)).toBe("review");
    expect(boardGroupOf({ state: "needs_you", waiting: q } as never)).toBe("needs");
    expect(boardGroupOf({ state: "needs_you", waiting: null })).toBe("needs");
  });

  it("puts planned work in Coming up, ended work in Done, and the rest in Working", () => {
    expect(boardGroupOf({ state: "planned", waiting: null })).toBe("coming");
    expect(boardGroupOf({ state: "done", waiting: null })).toBe("done");
    expect(boardGroupOf({ state: "working", waiting: null })).toBe("working");
  });

  it("filters by project, with No project for tasks in none of the listed ones", () => {
    const listed = new Set(["a"]);
    expect(inBoardProject("all", { projectId: "b" }, listed)).toBe(true);
    expect(inBoardProject("a", { projectId: "a" }, listed)).toBe(true);
    expect(inBoardProject("a", { projectId: "b" }, listed)).toBe(false);
    expect(inBoardProject(NO_PROJECT, { projectId: "b" }, listed)).toBe(true);
    expect(inBoardProject(NO_PROJECT, { projectId: "" }, listed)).toBe(true);
    expect(inBoardProject(NO_PROJECT, { projectId: "a" }, listed)).toBe(false);
  });
});
