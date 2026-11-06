import { describe, expect, it } from "vitest";
import { viewportWidthFor } from "@unicron/ui";
import { listModeFor, navigationFor, visibleSlots, type LayoutState } from "./layout";

/** The state at a real size. Short and landscape are worked out as Unicron's useViewport does. */
const at = (width: number, height: number, more: Partial<LayoutState> = {}): LayoutState => ({
  width,
  widthClass: viewportWidthFor(width),
  landscape: width >= height,
  short: width >= height && height < 480,
  fold: null,
  focus: "conversation",
  companion: "canvas",
  ...more,
});

describe("visibleSlots", () => {
  it("shows all three on the ultrawide", () => {
    expect(visibleSlots(at(5120, 2160))).toEqual(["conversation", "canvas", "tasks"]);
  });

  it("pairs conversation with the chosen companion on a laptop", () => {
    expect(visibleSlots(at(1440, 900, { companion: "tasks" }))).toEqual(["conversation", "tasks"]);
  });

  it("shows two on an iPad in landscape and one in portrait", () => {
    expect(visibleSlots(at(1180, 820, { focus: "tasks" }))).toEqual(["conversation", "tasks"]);
    expect(visibleSlots(at(820, 1180, { focus: "canvas" }))).toEqual(["canvas"]);
  });

  it("shows exactly one slot on a phone", () => {
    expect(visibleSlots(at(390, 844, { focus: "tasks" }))).toEqual(["tasks"]);
  });

  it("shows one slot on a phone in landscape, though it's as wide as a small tablet", () => {
    expect(visibleSlots(at(844, 390))).toEqual(["conversation"]);
    expect(visibleSlots(at(956, 440, { focus: "canvas" }))).toEqual(["canvas"]);
  });

  describe("iPhone Duo", () => {
    it("is a phone when folded, either way round", () => {
      expect(visibleSlots(at(382, 580))).toEqual(["conversation"]);
      expect(visibleSlots(at(594, 368))).toEqual(["conversation"]);
    });

    it("shows one slot open in portrait, and two open in landscape", () => {
      expect(visibleSlots(at(669, 867))).toEqual(["conversation"]);
      expect(visibleSlots(at(951, 585))).toEqual(["conversation", "canvas"]);
    });

    it("shows one slot in a window beside another", () => {
      expect(visibleSlots(at(385, 571))).toEqual(["conversation"]);
    });
  });

  describe("partly folded", () => {
    const book = { kind: "book" as const, sizes: [330, 330] };

    it("puts a slot on each side of a book-pose fold", () => {
      expect(visibleSlots(at(669, 867, { fold: book }))).toEqual(["conversation", "canvas"]);
      expect(visibleSlots(at(669, 867, { fold: book, focus: "tasks" }))).toEqual(["conversation", "tasks"]);
    });

    it("stays with one slot when the parts are too narrow to hold one each", () => {
      expect(visibleSlots(at(600, 800, { fold: { kind: "book", sizes: [290, 290] } }))).toEqual(["conversation"]);
    });

    it("doesn't change which slots show in a tabletop pose", () => {
      expect(visibleSlots(at(669, 867, { fold: { kind: "tabletop", sizes: [420, 420] } }))).toEqual(["conversation"]);
    });
  });
});

describe("navigationFor", () => {
  it.each([
    ["ultrawide", 5120, 2160, "pivot"],
    ["laptop", 1440, 900, "pivot"],
    ["iPad, landscape", 1180, 820, "pivot"],
    ["iPad, portrait", 820, 1180, "pivot"],
    ["iPhone", 390, 844, "app-nav"],
    ["iPhone, landscape", 844, 390, "app-nav"],
    ["Duo, folded", 382, 580, "app-nav"],
    ["Duo, folded, landscape", 594, 368, "app-nav"],
    ["Duo, open", 669, 867, "pivot"],
    ["Duo, open, landscape", 951, 585, "pivot"],
    ["Duo, two windows", 385, 571, "app-nav"],
  ])("%s", (_, width, height, expected) => {
    expect(navigationFor(at(width, height))).toBe(expected);
  });

  it("offers the companion toggle when a fold shows two slots", () => {
    expect(navigationFor(at(669, 867, { fold: { kind: "book", sizes: [330, 330] } }))).toBe("companion-toggle");
  });
});

describe("listModeFor", () => {
  it.each([
    ["ultrawide", 5120, 2160, "pinned"],
    ["laptop", 1440, 900, "pinned"],
    ["iPad, landscape", 1180, 820, "pinned"],
    ["iPad, portrait", 820, 1180, "sheet"],
    ["iPhone", 390, 844, "sheet"],
    ["iPhone, landscape", 844, 390, "sheet"],
    ["large iPhone, landscape", 956, 440, "sheet"],
    ["Duo, open", 669, 867, "sheet"],
    ["Duo, open, landscape", 951, 585, "sheet"],
  ])("%s", (_, width, height, expected) => {
    expect(listModeFor(at(width, height))).toBe(expected);
  });

  it("stays out of the way on a short window, however wide", () => {
    expect(listModeFor(at(1440, 400))).toBe("sheet");
  });
});
