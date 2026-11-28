import { describe, expect, it } from "vitest";
import { sourceRisk } from "@warpcore/contracts";
import { ageWords, cappedCount, clockTime, count, countdown, markCount, meta, riskWord, rowTime, runClock } from "./format";

describe("counts", () => {
  it("are plain digits, with a comma from 1,000 (Unicron 2.0)", () => {
    expect(count(0)).toBe("0");
    expect(count(7)).toBe("7");
    expect(count(41)).toBe("41");
    expect(count(100)).toBe("100");
    expect(count(146)).toBe("146");
    expect(count(1204)).toBe("1,204");
  });

  it("stop at 99+ on a mark", () => {
    expect(markCount(3)).toBe("3");
    expect(markCount(99)).toBe("99");
    expect(markCount(100)).toBe("99+");
  });

  it("take a plus when the list came back at its cap", () => {
    expect(cappedCount(12, 200)).toBe("12");
    expect(cappedCount(199, 200)).toBe("199");
    expect(cappedCount(200, 200)).toBe("200+");
    expect(cappedCount(100, 100)).toBe("100+");
  });
});

describe("a row's time (Warpcore 32: the rule the four apps share)", () => {
  // Thursday 12 November 2026, 14:26, on this device's clock.
  const now = new Date(2026, 10, 12, 14, 26).getTime();
  const at = (...parts: [number, number, number, number?, number?]) => new Date(...parts).toISOString();

  it("is the clock time today, the weekday this week, and the date before that", () => {
    // Today, on the person's own clock (page review issue 9): `9:05 AM` on an en-US device.
    expect(rowTime(at(2026, 10, 12, 9, 5), now)).toBe(clockTime(new Date(2026, 10, 12, 9, 5)));
    expect(rowTime(at(2026, 10, 12, 0, 1), now)).toMatch(/^12:01\sAM$|^0?0:01$/);
    expect(rowTime(at(2026, 10, 11, 23, 59), now)).toBe("Wed");
    expect(rowTime(at(2026, 10, 6, 12), now)).toBe("Fri");
    expect(rowTime(at(2026, 10, 5, 12), now)).toBe("Nov 5");
    expect(rowTime(at(2025, 11, 30, 12), now)).toBe("Dec 30, 2025");
  });

  it("says how long ago in words, for its tooltip", () => {
    const before = (ms: number) => new Date(now - ms).toISOString();
    expect(ageWords(before(20_000), now)).toBe("just now");
    expect(ageWords(before(60_000), now)).toBe("1 minute ago");
    expect(ageWords(before(4 * 60_000), now)).toBe("4 minutes ago");
    expect(ageWords(before(3 * 3_600_000), now)).toBe("3 hours ago");
    expect(ageWords(before(2 * 86_400_000), now)).toBe("2 days ago");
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
  it("join facts with ·", () => {
    expect(meta("Repo work", "Coding", "3h")).toBe("Repo work · Coding · 3h");
  });

  it("leave out a missing fact, with its separator", () => {
    expect(meta("3h", null, "Work")).toBe("3h · Work");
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
