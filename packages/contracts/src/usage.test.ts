import { describe, expect, it } from "vitest";
import { limitLevel } from "./usage";

describe("limitLevel", () => {
  it("goes by what's left", () => {
    expect([100, 21, 20, 6, 5, 0].map((left) => limitLevel(left))).toEqual(["ok", "ok", "low", "low", "out", "out"]);
  });
  it("takes the agent's own warning early, but never over nearly out", () => {
    expect(limitLevel(60, true)).toBe("low");
    expect(limitLevel(3, true)).toBe("out");
  });
});
