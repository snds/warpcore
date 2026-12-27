import { describe, expect, it } from "vitest";
import { dueWords, laterWords, snoozeOptions } from "./snooze";

/** Tuesday, Dec 22, 2026, 2:00 PM on the device's own clock. */
const NOW = new Date(2026, 11, 22, 14);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
const options = (kind: Parameters<typeof snoozeOptions>[0]["kind"], due: Date | null, now = NOW) => snoozeOptions({ kind, dueAt: due?.toISOString() ?? null }, now).map((o) => [o.label, o.at]);

describe("when a notification can come back", () => {
  it("counts back from its deadline, then offers tomorrow", () => {
    expect(options("signin", at(25, 17))).toEqual([
      ["Day before", at(24, 9)],
      ["1 hour before", at(25, 16)],
      ["Tomorrow", at(23, 9)],
    ]);
  });

  it("never passes the deadline, repeats a time, or offers one that's gone", () => {
    expect(options("signin", at(24, 17))).toEqual([
      ["Day before", at(23, 9)],
      ["1 hour before", at(24, 16)],
    ]);
    expect(options("signin", at(22, 20))).toEqual([["1 hour before", at(22, 19)]]);
    expect(options("signin", at(22, 14, 30))).toEqual([]);
  });

  it("without a deadline counts from now, and leaves out next week for what's broken", () => {
    expect(options("workspace", null)).toEqual([
      ["In 1 hour", at(22, 15)],
      ["Tonight", at(22, 20)],
      ["Tomorrow", at(23, 9)],
      ["Next week", at(28, 9)],
    ]);
    expect(options("models", null).map(([label]) => label)).toEqual(["In 1 hour", "Tomorrow"]);
    expect(options("workspace", null, at(22, 21)).map(([label]) => label)).toEqual(["In 1 hour", "Tomorrow", "Next week"]);
  });

  it("next week is the coming Monday; on a Sunday that's tomorrow, said once", () => {
    expect(options("automation", null, at(27, 10)).at(-1)).toEqual(["Tomorrow", at(28, 9)]);
    expect(options("automation", null, at(28, 10)).at(-1)).toEqual(["Next week", new Date(2027, 0, 4, 9)]);
  });
});

describe("its words", () => {
  it("names a due day the way someone would say it", () => {
    expect([at(22, 23), at(23, 1), at(25, 9), at(31, 9)].map((d) => dueWords(d.toISOString(), NOW))).toEqual(["today", "tomorrow", "Friday", "Dec 31"]);
  });

  it("says when it comes back, with no more than it needs", () => {
    expect(laterWords(at(22, 16), NOW)).toBe("4:00 PM");
    expect(laterWords(at(24, 9), NOW)).toBe("Thu 9:00 AM");
    expect(laterWords(at(31, 9), NOW)).toBe("Dec 31, 9:00 AM");
  });
});
