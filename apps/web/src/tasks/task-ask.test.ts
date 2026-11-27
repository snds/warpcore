import { describe, expect, it } from "vitest";
import { answerFor, askChoices } from "./task-ask";

describe("askChoices", () => {
  it("offers Deny, recommended, then Allow once, for a yes-or-no question", () => {
    expect(askChoices(true)).toEqual([{ label: "Deny", recommended: true }, { label: "Allow once" }]);
  });
  it("offers none for a question that takes words: it opens the task", () => {
    expect(askChoices(false)).toEqual([]);
  });
  it("offers the answers a question came with, its recommended one primary", () => {
    expect(askChoices(false, [{ label: "Postgres", recommended: true }, { label: "SQLite", recommended: false }])).toEqual([
      { label: "Postgres", recommended: true },
      { label: "SQLite" },
    ]);
  });
  it("sends an offered answer back as the reply, in its own words", () => {
    expect(answerFor("SQLite", false)).toEqual({ how: "reply", text: "SQLite" });
    expect(answerFor("Allow once", true)).toEqual({ how: "once" });
    expect(answerFor("Deny", true)).toEqual({ how: "deny" });
  });
});
