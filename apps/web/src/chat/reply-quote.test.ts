import { describe, expect, it } from "vitest";
import { QUOTE_CHARS, quotedParts, quoteLine, withQuote } from "./reply-quote";

describe("reply quotes (TH.8)", () => {
  it("sends the message alone when nothing is quoted", () => {
    expect(withQuote(null, "Yes")).toBe("Yes");
  });

  it("quotes each line as Markdown, then a blank line and the message", () => {
    expect(withQuote({ who: "General", text: "One\n\nTwo" }, "Yes")).toBe("> One\n>\n> Two\n\nYes");
  });

  it("cuts a long quote at a word, with an ellipsis", () => {
    const long = "word ".repeat(100);
    const sent = withQuote({ who: "General", text: long }, "Yes");
    const quote = sent.split("\n\n")[0]!;
    expect(quote.length).toBeLessThanOrEqual(QUOTE_CHARS + 3);
    expect(quote.endsWith("word…")).toBe(true);
  });

  it("shows one plain line: no Markdown, no code, no line breaks", () => {
    expect(quoteLine("## Plan\n\n- **Add** [axe](https://x.test)\n```ts\nconst a = 1;\n```\nDone")).toBe("Plan - Add axe Done");
  });

  it("splits a sent reply back into its quote and its words, escaped or not", () => {
    expect(quotedParts(withQuote({ who: "Claude", text: "Two lines\nof it" }, "Finish it"))).toEqual({ quote: "Two lines\nof it", body: "Finish it" });
    expect(quotedParts("&gt; Here's a short answer\n\nHow much faster?")).toEqual({ quote: "Here's a short answer", body: "How much faster?" });
    expect(quotedParts("> no blank line after\nstill quoted?")).toBeNull();
    expect(quotedParts("Just words")).toBeNull();
  });
});
