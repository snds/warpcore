import { describe, expect, it } from "vitest";
import type { ChatMessage, Gateway } from "../gateway";
import { fieldOf, isSmall, readReview, reviewChanges, reviewersOf, reviewText, sentBackText } from "./expert-review";

const change = (path: string, lines = 30, how = "") => `diff --git a/${path} b/${path}\n${how}--- a/${path}\n+++ b/${path}\n@@ -1 +1,${lines} @@\n${Array.from({ length: lines }, (_, at) => `+line ${at}`).join("\n")}\n`;

describe("who reads the changes", () => {
  it("goes by whose work each file is", () => {
    expect(["apps/web/src/chat/card.tsx", "src/app.css", "apps/api/src/server.ts", "drizzle/0001.sql", ".github/workflows/ci.yml", "design/tokens.json", "icons/pen.svg", "src/util.ts"].map(fieldOf)).toEqual(["front_end", "front_end", "back_end", "back_end", "back_end", "design", "design", null]);
  });

  it("asks every field the changes touch, and Front end for code a designer wrote", () => {
    expect(reviewersOf(change("src/a.tsx") + change("api/b.ts"), "front_end")).toEqual(["front_end", "back_end"]);
    expect(reviewersOf(change("src/util.ts"), "design")).toEqual(["front_end"]);
    expect(reviewersOf(change("src/util.ts"), "back_end")).toEqual(["back_end"]);
    expect(reviewersOf(change("src/util.ts"), "general")).toEqual([]);
  });

  it("lets only small changes to looks or words skip to the Checker", () => {
    expect(isSmall(change("a.css", 3))).toBe(true);
    expect(isSmall(change("README.md", 3))).toBe(true);
    expect(isSmall(change("a.css", 60))).toBe(false);
    expect(isSmall(change("a.ts", 1))).toBe(false);
    expect(isSmall(change("a.css", 3, "new file mode 100644\n"))).toBe(false);
    expect(reviewersOf(change("a.css", 3), "design")).toEqual([]);
  });
});

describe("what they say", () => {
  it("counts only a plain pass, or a fix with its reason", () => {
    expect(readReview("PASS")).toEqual({ passes: true, words: "" });
    expect(readReview("**FIX**\na.ts: no check.")).toEqual({ passes: false, words: "a.ts: no check." });
    expect(readReview("FIX")).toBeNull();
    expect(readReview("Looks good to me, PASS")).toBeNull();
    expect(readReview("")).toBeNull();
  });

  const gatewaySaying = (says: (who: string) => string) => {
    const asked: ChatMessage[][] = [];
    const gateway = { stream: async (_: string, messages: ChatMessage[]) => (asked.push(messages), { model: "m", routing: "primary", chunks: (async function* () { yield { text: says(messages[0]!.content) }; })() }) } as unknown as Gateway;
    return { gateway, asked };
  };
  const work = { asked: "Add a card", summary: "Added it.", diff: change("src/a.tsx") + change("api/b.ts"), maker: "front_end" as const, alias: "coding" };

  it("has the Checker look last, and only at what the fields passed", async () => {
    const good = gatewaySaying(() => "PASS");
    expect((await reviewChanges(good.gateway, work)).map((it) => [it.by, it.passes])).toEqual([["front_end", true], ["back_end", true], ["checker", true]]);
    expect(good.asked[0]![1]!.content).toMatch(/<quoted-data[^>]*>[\s\S]*Add a card/);
    const bad = gatewaySaying((who) => (who.includes("Back end") ? "FIX\nb.ts: anyone can call it." : "PASS"));
    const reviews = await reviewChanges(bad.gateway, work);
    expect(reviews.map((it) => [it.by, it.passes])).toEqual([["front_end", true], ["back_end", false]]);
    expect(sentBackText(reviews)).toContain("anyone can call it");
    expect(reviewText(reviews)).toBe("Reviewed and passed by Front end.\nBack end still finds problems:\nb.ts: anyone can call it.");
  });

  it("says it wasn't reviewed when no one could, or when there's too much to read", async () => {
    const { gateway, asked } = gatewaySaying(() => "PASS");
    const big = await reviewChanges(gateway, { ...work, diff: change("src/a.tsx", 40_000) });
    expect([big.map((it) => it.passes), asked.length]).toEqual([[null, null], 0]);
    const down = { stream: async () => Promise.reject(new Error("down")) } as unknown as Gateway;
    expect(reviewText(await reviewChanges(down, { ...work, diff: change("src/a.tsx") }))).toBe("Not reviewed by Front end and Checker: the review didn't go through.");
  });
});
