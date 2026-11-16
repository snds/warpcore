import { describe, expect, it } from "vitest";
import { sourceRisk } from "@warpcore/contracts";
import { ago, cappedCount, count, countdown, markCount, meta, riskWord, runClock } from "./format";

describe("counts", () => {
  it("have three digits, and a comma from 1,000 (Unicron 13)", () => {
    expect(count(0)).toBe("000");
    expect(count(7)).toBe("007");
    expect(count(41)).toBe("041");
    expect(count(100)).toBe("100");
    expect(count(146)).toBe("146");
    expect(count(1204)).toBe("1,204");
  });

  it("stop at 99+ on a mark", () => {
    expect(markCount(3)).toBe("03");
    expect(markCount(99)).toBe("99");
    expect(markCount(100)).toBe("99+");
  });

  it("take a plus when the list came back at its cap", () => {
    expect(cappedCount(12, 200)).toBe("012");
    expect(cappedCount(199, 200)).toBe("199");
    expect(cappedCount(200, 200)).toBe("200+");
    expect(cappedCount(100, 100)).toBe("100+");
  });
});

describe("relative times", () => {
  const now = new Date("2026-11-12T14:26:00Z").getTime();
  const before = (ms: number) => new Date(now - ms).toISOString();

  it("go from now to minutes, hours and days", () => {
    expect(ago(before(20_000), now)).toBe("now");
    expect(ago(before(4 * 60_000), now)).toBe("4m");
    expect(ago(before(3 * 3_600_000), now)).toBe("3h");
    expect(ago(before(2 * 86_400_000), now)).toBe("2d");
  });

  it("become a date after a week", () => {
    expect(ago("2026-11-03T12:00:00Z", now)).toBe(new Date("2026-11-03T12:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric" }));
    expect(ago("2026-11-03T12:00:00Z", now)).not.toMatch(/\dd$/);
  });
});

describe("clocks", () => {
  it("count a run up as MM:SS", () => {
    expect(runClock(0)).toBe("00:00");
    expect(runClock(252_000)).toBe("04:12");
    expect(runClock(3_852_000)).toBe("1:04:12");
  });

  it("count down as MM:SS, then seconds under a minute", () => {
    expect(countdown(29 * 60_000 + 5_000)).toBe("29:05");
    expect(countdown(60_000)).toBe("01:00");
    expect(countdown(45_000)).toBe("45 S");
    expect(countdown(4_200)).toBe("05 S");
    expect(countdown(-10)).toBe("00 S");
  });
});

describe("meta lines", () => {
  it("join facts with //", () => {
    expect(meta("Repo work", "Coding", "3h")).toBe("Repo work // Coding // 3h");
  });

  it("leave out a missing fact, with its separator", () => {
    expect(meta("3h", null, "Work")).toBe("3h // Work");
    expect(meta(undefined, "", false, "3h")).toBe("3h");
    expect(meta()).toBe("");
  });
});

describe("risk", () => {
  it("says a source's risk in words", () => {
    expect(riskWord(1)).toBe("Low risk");
    expect(riskWord(2)).toBe("Medium risk");
    expect(riskWord(3)).toBe("Higher risk");
    expect(riskWord(sourceRisk({ url: "https://codeload.github.com/snds/", keyHeader: null }))).toBe("Low risk");
    expect(riskWord(sourceRisk({ url: "https://example.com/", keyHeader: "authorization" }))).toBe("Higher risk");
  });
});
