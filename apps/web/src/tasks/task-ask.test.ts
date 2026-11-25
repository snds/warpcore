import { describe, expect, it } from "vitest";
import { askChoices } from "./task-ask";

describe("askChoices", () => {
  it("offers Deny, recommended, then Allow once, for a yes-or-no question", () => {
    expect(askChoices(true)).toEqual([{ label: "Deny", recommended: true }, { label: "Allow once" }]);
  });
  it("offers none for a question that takes words: it opens the task", () => {
    expect(askChoices(false)).toEqual([]);
  });
});
