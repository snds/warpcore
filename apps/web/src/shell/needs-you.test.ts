import { describe, expect, it } from "vitest";
import type { TaskView } from "@warpcore/contracts";
import { newlyWaiting } from "./needs-you";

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
