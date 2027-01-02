import { describe, expect, it } from "vitest";
import type { TaskRunState, TaskView } from "@warpcore/contracts";
import { groupWork, WORK_GROUPS, workGroupOf } from "./work-groups";

const work = (title: string, state: TaskRunState, minute: number, kind?: "question" | "proposal") =>
  ({ id: title, title, state, waiting: kind ? { kind } : null, updatedAt: `2026-11-12T14:${String(minute).padStart(2, "0")}:00.000Z` }) as TaskView;
const titles = (tasks: TaskView[]) => tasks.map((t) => t.title);

describe("the groups Home and the Board share (design check decision 3)", () => {
  it("are Needs you, Working, Coming up, and Done, in that order", () => {
    expect(WORK_GROUPS.map((it) => it.title)).toEqual(["Needs you", "Working", "Coming up", "Done"]);
  });

  it("puts every state in one of them, and failed work in Needs you", () => {
    const where: Record<TaskRunState, string> = { planned: "coming", queued: "coming", thinking: "working", working: "working", paused: "working", needs_you: "needs", failed: "needs", stopped: "done", done: "done" };
    for (const [state, group] of Object.entries(where)) expect(workGroupOf({ state: state as TaskRunState })).toBe(group);
  });

  const MIX = [work("Review new", "needs_you", 50, "proposal"), work("Asked late", "needs_you", 40, "question"), work("Failed early", "failed", 10), work("Review old", "needs_you", 5, "proposal"), work("B", "working", 1), work("A", "queued", 2)];

  it("sorts Most urgent by the longest wait, with changes to look over last", () => {
    expect(titles(groupWork(MIX).needs)).toEqual(["Failed early", "Asked late", "Review new", "Review old"]);
    expect(titles(groupWork(MIX).working)).toEqual(["B"]);
    expect(titles(groupWork(MIX).coming)).toEqual(["A"]);
  });

  it("sorts by the newest change, or by name, inside the groups", () => {
    expect(titles(groupWork(MIX, "recent").needs)).toEqual(["Review new", "Asked late", "Failed early", "Review old"]);
    expect(titles(groupWork(MIX, "name").needs)).toEqual(["Asked late", "Failed early", "Review new", "Review old"]);
  });
});
