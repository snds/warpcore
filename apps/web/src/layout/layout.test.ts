import { describe, expect, it } from "vitest";
import { breakpointFor, navigationFor, visibleSlots, type LayoutState } from "./layout";

const base: LayoutState = { breakpoint: "desktop", landscape: true, focus: "conversation", companion: "canvas" };

describe("breakpointFor", () => {
  it.each([
    [5120, "ultrawide"],
    [2560, "ultrawide"],
    [2559, "desktop"],
    [1280, "desktop"],
    [1024, "tablet"],
    [768, "tablet"],
    [767, "phone"],
    [390, "phone"],
  ])("%i px is %s", (w, bp) => expect(breakpointFor(w)).toBe(bp));
});

describe("visibleSlots", () => {
  it("shows all three on the ultrawide", () => {
    expect(visibleSlots({ ...base, breakpoint: "ultrawide" })).toEqual(["conversation", "canvas", "tasks"]);
  });

  it("pairs conversation with the chosen companion on desktop", () => {
    expect(visibleSlots({ ...base, companion: "tasks" })).toEqual(["conversation", "tasks"]);
  });

  it("shows two in tablet landscape and one in portrait", () => {
    expect(visibleSlots({ ...base, breakpoint: "tablet", focus: "tasks" })).toEqual(["conversation", "tasks"]);
    expect(visibleSlots({ ...base, breakpoint: "tablet", landscape: false, focus: "canvas" })).toEqual(["canvas"]);
  });

  it("shows exactly one slot on the phone", () => {
    expect(visibleSlots({ ...base, breakpoint: "phone", focus: "tasks" })).toEqual(["tasks"]);
  });
});

describe("navigationFor", () => {
  it("matches the plan's table", () => {
    expect(navigationFor("ultrawide", true)).toBe("none");
    expect(navigationFor("desktop", true)).toBe("companion-toggle");
    expect(navigationFor("tablet", false)).toBe("top-switcher");
    expect(navigationFor("phone", false)).toBe("bottom-tabs");
  });
});
