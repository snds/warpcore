import { describe, expect, it } from "vitest";
import { shouldShowTooOld } from "./new-version";

/**
 * A new version is a mark on the way into Settings (cross-app decisions §3), never a banner. The one
 * exception: a copy too old to read its server's answers, with a newer build on offer.
 */
describe("the too-old banner", () => {
  it("shows only when a newer build is on offer and an answer failed this copy's schema", () => {
    expect(shouldShowTooOld("newbuild", true, null)).toBe(true);
    expect(shouldShowTooOld("newbuild", false, null)).toBe(false);
    expect(shouldShowTooOld(null, true, null)).toBe(false);
    expect(shouldShowTooOld(null, false, null)).toBe(false);
  });

  it("Not now puts it away for that build, and a later build brings it back", () => {
    expect(shouldShowTooOld("newbuild", true, "newbuild")).toBe(false);
    expect(shouldShowTooOld("newerstill", true, "newbuild")).toBe(true);
  });
});
