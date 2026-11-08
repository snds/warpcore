import { describe, expect, it } from "vitest";
import { loosened, overBudget } from "./perf-budget.mjs";

describe("performance budgets", () => {
  const before = { bundle: { initialJsGzipKb: 280 }, phone: { lcpMs: 3000 } };

  it("only tighten", () => {
    expect(loosened(before, { bundle: { initialJsGzipKb: 270 }, phone: { lcpMs: 3000, fcpMs: 1000 } })).toEqual([]);
    expect(loosened(before, { bundle: { initialJsGzipKb: 281 }, phone: { lcpMs: 3000 } })).toEqual(["bundle.initialJsGzipKb: 280 → 281"]);
  });

  it("can't be dropped to escape them", () => {
    expect(loosened(before, { bundle: { initialJsGzipKb: 280 }, phone: {} })).toEqual(["phone.lcpMs: 3000 → removed"]);
  });

  it("fail only what's over", () => {
    expect(overBudget({ a: 10, b: 5 }, { a: 10, b: 5.1, c: 99 })).toEqual(["b: 5.1 is over its budget of 5"]);
  });
});
