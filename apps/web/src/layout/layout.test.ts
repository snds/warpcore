import { describe, expect, it } from "vitest";
import { detailPlacementFor, viewportWidthFor, type ViewportFold } from "@unicron/ui";
import { listModeFor, navigationFor } from "./layout";

/** The state at a real size. Short and landscape are worked out as Unicron's useViewport does. */
const at = (width: number, height: number, fold: ViewportFold = null) => {
  const widthClass = viewportWidthFor(width);
  const landscape = width >= height;
  const short = landscape && height < 480;
  return { width, widthClass, short, detailPlacement: detailPlacementFor({ widthClass, landscape, short, fold }) };
};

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

  it("keeps a column off a book-pose fold, which it would push things across", () => {
    expect(navigationFor(at(669, 867, { kind: "book", sizes: [330, 330] }))).toBe("toggle");
  });

  it("isn't changed by a tabletop pose", () => {
    expect(navigationFor(at(669, 867, { kind: "tabletop", sizes: [430, 430] }))).toBe("pivot");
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
