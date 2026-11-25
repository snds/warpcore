import { describe, expect, it } from "vitest";
import { greeting, summaryLine } from "./home";
import { projectState } from "./project-rows";

describe("Home's words", () => {
  it("greets by the device's hour", () => {
    expect(greeting(new Date(2026, 10, 24, 8))).toBe("Good morning");
    expect(greeting(new Date(2026, 10, 24, 13))).toBe("Good afternoon");
    expect(greeting(new Date(2026, 10, 24, 19))).toBe("Good evening");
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
