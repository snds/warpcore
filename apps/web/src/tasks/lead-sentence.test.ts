import { describe, expect, it } from "vitest";
import { leadSentence } from "./task-block";

describe("leadSentence", () => {
  it("keeps the first sentence as plain words", () => {
    const summary = "I've created a simple script called `check_chili.sh` that will help. To run it: ```bash ./check_chili.sh ``` Done.";
    expect(leadSentence(summary)).toBe("I've created a simple script called check_chili.sh that will help.");
  });

  it("drops code blocks and cuts a long sentence", () => {
    expect(leadSentence("```js\nx()\n```\nFixed the export button")).toBe("Fixed the export button");
    expect(leadSentence("a".repeat(200), 20)).toBe(`${"a".repeat(19)}…`);
    expect(leadSentence(null)).toBe("");
  });
});
