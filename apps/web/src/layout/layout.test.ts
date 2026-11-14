import { describe, expect, it } from "vitest";
import { detailPlacementFor, viewportWidthFor, type ViewportFold } from "@unicron/ui";
import { listFitsBesidePanel, listModeFor } from "./layout";

/** The state at a real size. Short and landscape are worked out as Unicron's useViewport does. */
const at = (width: number, height: number, fold: ViewportFold = null) => {
  const widthClass = viewportWidthFor(width);
  const landscape = width >= height;
  const short = landscape && height < 480;
  return { width, widthClass, short, detailPlacement: detailPlacementFor({ widthClass, landscape, short, fold }) };
};

describe("listModeFor", () => {
  it.each([
    ["ultrawide", 5120, 2160, "pinned"],
    ["laptop", 1440, 900, "pinned"],
    ["small laptop", 1280, 800, "pinned"],
    ["iPad, landscape", 1180, 820, "pinned"],
    ["the narrowest expanded window", 1024, 768, "pinned"],
    ["one under it", 1023, 768, "pushed"],
    ["iPad, portrait", 820, 1180, "pushed"],
    ["Duo, open", 669, 867, "pushed"],
    ["Duo, open, landscape", 951, 585, "pushed"],
    ["the narrowest medium window", 600, 900, "pushed"],
    ["one under it", 599, 900, "sheet"],
    ["iPhone", 390, 844, "sheet"],
    ["Duo, folded", 382, 580, "sheet"],
    ["Duo, two windows", 385, 571, "sheet"],
    ["iPhone, landscape", 844, 390, "sheet"],
    ["large iPhone, landscape", 956, 440, "sheet"],
    ["Duo, folded, landscape", 594, 368, "sheet"],
  ])("%s", (_, width, height, expected) => {
    expect(listModeFor(at(width, height))).toBe(expected);
  });

  it("stays out of the way on a short window, however wide", () => {
    expect(listModeFor(at(1440, 400))).toBe("sheet");
  });

  it("keeps a column off a book-pose fold, which it would push things across", () => {
    expect(listModeFor(at(669, 867, { kind: "book", sizes: [330, 330] }))).toBe("sheet");
    expect(listModeFor(at(1100, 800, { kind: "book", sizes: [540, 540] }))).toBe("sheet");
  });

  it("isn't changed by a tabletop pose", () => {
    expect(listModeFor(at(669, 867, { kind: "tabletop", sizes: [430, 430] }))).toBe("pushed");
  });
});

describe("listFitsBesidePanel", () => {
  it.each([
    ["ultrawide", 5120, true],
    ["laptop", 1440, true],
    ["from 1280", 1280, true],
    ["one under it", 1279, false],
    ["iPad, landscape", 1180, false],
    ["the narrowest expanded window", 1024, false],
  ])("%s", (_, width, expected) => {
    expect(listFitsBesidePanel({ width })).toBe(expected);
  });
});
