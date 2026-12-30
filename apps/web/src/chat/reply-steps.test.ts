import { describe, expect, it } from "vitest";
import { endOpen, foldedLine, stepEnded, stepStarted, stepTime, toolWords } from "./reply-steps";

describe("living reply steps (TH.9)", () => {
  it("says each tool in plain words, and an unknown one by its name", () => {
    expect(toolWords("set_reminder")).toBe("Setting a reminder");
    expect(toolWords("linear_search")).toBe("Using linear search");
  });

  it("opens a step at a call, ends it at its result, and words end any still open", () => {
    let steps = stepStarted([], { id: "a", name: "start_task" }, 1_000);
    expect(steps).toEqual([{ id: "a", label: "Starting work", startedAt: 1_000, endedAt: null }]);
    steps = stepEnded(steps, "a", 4_000);
    expect(steps[0]!.endedAt).toBe(4_000);
    steps = stepStarted(steps, { id: "b", name: "web_search" }, 5_000);
    steps = endOpen(steps, 11_000);
    expect(steps.map((s) => s.endedAt)).toEqual([4_000, 11_000]);
  });

  it("a new call ends the one before it", () => {
    const steps = stepStarted(stepStarted([], { id: "a", name: "x" }, 0), { id: "b", name: "y" }, 2_000);
    expect(steps[0]!.endedAt).toBe(2_000);
    expect(steps[1]!.endedAt).toBeNull();
  });

  it("a call that comes again says how far it is, and starts nothing", () => {
    const steps = stepStarted([], { id: "a", name: "bring_in" }, 0);
    expect(stepStarted(steps, { id: "a", name: "bring_in" }, 2_000)).toEqual([{ id: "a", label: "Working with others", startedAt: 0, endedAt: null }]);
  });

  it("folds finished steps into one quiet line with their time", () => {
    expect(foldedLine([])).toBeNull();
    expect(foldedLine([{ id: "a", label: "x", startedAt: 0, endedAt: 3_000 }])).toBe("1 step · 0:03");
    expect(foldedLine([{ id: "a", label: "x", startedAt: 0, endedAt: 3_000 }, { id: "b", label: "y", startedAt: 3_000, endedAt: 69_000 }])).toBe("2 steps · 1:09");
    expect(stepTime(-5)).toBe("0:00");
  });
});
