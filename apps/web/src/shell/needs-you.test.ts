import { describe, expect, it } from "vitest";
import type { TaskView } from "@warpcore/contracts";
import { newlyDone, newlyWaiting } from "./needs-you";

const task = (id: string) => ({ id }) as unknown as TaskView;

describe("newlyWaiting (TH.12)", () => {
  it("raises nothing on the first look, since Home and the dot already say what waited", () => {
    expect(newlyWaiting(null, [task("a"), task("b")])).toEqual([]);
  });

  it("raises only the tasks that began to wait since the last look", () => {
    expect(newlyWaiting(new Set(["a"]), [task("a"), task("b")]).map((t) => t.id)).toEqual(["b"]);
    expect(newlyWaiting(new Set(["a", "b"]), [task("a")])).toEqual([]);
  });
});

describe("newlyDone (Project Settings, Notifications)", () => {
  const at = (id: string, state: string) => ({ id, state }) as unknown as TaskView;
  it("raises nothing on the first look, and only tasks seen before as not done", () => {
    expect(newlyDone(null, [at("a", "done")])).toEqual([]);
    const before = new Map([
      ["a", "working"],
      ["b", "done"],
    ]);
    expect(newlyDone(before, [at("a", "done"), at("b", "done"), at("c", "done")]).map((t) => t.id)).toEqual(["a"]);
  });
});
