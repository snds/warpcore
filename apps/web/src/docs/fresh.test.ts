import { describe, expect, it } from "vitest";
import { docFrom, markFresh, takeFresh } from "./fresh";

describe("a reply as a doc", () => {
  it("takes its first heading as the title and leaves the rest", () => {
    expect(docFrom("# Moving *house*\n\nPack first.\n\n## Then\nGo.")).toEqual({ title: "Moving house", text: "Pack first.\n\n## Then\nGo." });
  });
  it("has no title without one at the top", () => {
    expect(docFrom("Here it is.\n\n# Later")).toEqual({ title: null, text: "Here it is.\n\n# Later" });
    expect(docFrom("## Second level\nText")).toEqual({ title: null, text: "## Second level\nText" });
  });
});

it("a fresh doc's mark is taken once", () => {
  markFresh("a", "words");
  expect(takeFresh("a")).toEqual({ text: "words" });
  expect(takeFresh("a")).toBeNull();
});
