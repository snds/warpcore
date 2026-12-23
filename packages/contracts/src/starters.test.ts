import { describe, expect, it } from "vitest";
import { STARTERS, starterMessage, starterOf } from "./starters";

describe("the chips above the box", () => {
  it("send their own words, with whatever was typed after them", () => {
    expect(starterMessage("task")).toBe(STARTERS.task);
    expect(starterMessage("doc", "  moving house ")).toBe(`${STARTERS.doc}: moving house`);
  });
  it("are read back from the message, and nothing else is", () => {
    expect(starterOf(STARTERS.search)).toEqual({ starter: "search", typed: "" });
    expect(starterOf(starterMessage("task", "tidy the garage"))).toEqual({ starter: "task", typed: "tidy the garage" });
    expect(starterOf("Help me plan a tasking system")).toBeNull();
    expect(starterOf("hello")).toBeNull();
  });
});
