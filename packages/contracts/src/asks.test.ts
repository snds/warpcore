import { describe, expect, it } from "vitest";
import { parseAsk } from "./tasks";

describe("parseAsk (structured asks)", () => {
  it("takes offered answers off the end, with the starred one recommended", () => {
    expect(parseAsk("Which database? [options: Postgres* | SQLite]")).toEqual({
      question: "Which database?",
      choices: [
        { label: "Postgres", recommended: true },
        { label: "SQLite", recommended: false },
      ],
    });
  });
  it("accepts 'option' and odd spacing, and only the first star counts", () => {
    expect(parseAsk("Pick one [ Option :a* |b*| c ]").choices).toEqual([
      { label: "a", recommended: true },
      { label: "b", recommended: false },
      { label: "c", recommended: false },
    ]);
  });
  it("leaves the line whole when the options don't make a choice", () => {
    for (const line of ["Which? [options: only]", "Which? [options: a | A]", "Which? [options: a | b | c | d | e]", "[options: a | b]", "Plain question?", "Keep [this] as is?"]) {
      expect(parseAsk(line)).toEqual({ question: line, choices: [] });
    }
  });
});
