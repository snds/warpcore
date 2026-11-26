import type { Schedule } from "@warpcore/contracts";

/** The wall-clock parts of `at` in `timeZone`. */
function partsIn(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    weekday: "short",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { year: +get("year"), month: +get("month"), day: +get("day"), hour: +get("hour"), minute: +get("minute"), second: +get("second"), weekday };
}

/** How far `timeZone` is ahead of UTC at `at`, in ms. */
function offsetAt(at: Date, timeZone: string): number {
  const p = partsIn(at, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at.getTime() / 1000) * 1000;
}

/**
 * The instant a wall-clock time in `timeZone` names. A time skipped by a spring-forward change moves forward by the
 * gap (02:30 becomes 03:30), as calendars do; a time that happens twice in a fall-back change takes the first one.
 */
export function zonedInstant(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const first = guess - offsetAt(new Date(guess), timeZone);
  const second = guess - offsetAt(new Date(first), timeZone);
  // Both readings of a repeated hour: the earlier one is the first time the clock shows it.
  const candidates = [first, second].filter((t) => {
    const p = partsIn(new Date(t), timeZone);
    return p.year === year && p.month === month && p.day === day && p.hour === hour && p.minute === minute;
  });
  if (candidates.length) return new Date(Math.min(...candidates));
  // In a gap: the clock jumped past this time. The later reading is the same wall time shifted by the gap.
  return new Date(Math.max(first, second));
}

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/**
 * When `schedule` next runs strictly after `after`, or null if it never will (a one-time schedule already past).
 * Repeats are worked out on the schedule's own calendar, so 09:00 stays 09:00 across daylight-saving changes.
 */
export function nextRun(schedule: Schedule, after: Date): Date | null {
  if (schedule.repeat === "once") {
    const at = new Date(schedule.at);
    return at.getTime() > after.getTime() ? at : null;
  }
  const [hour, minute] = schedule.time.split(":").map(Number) as [number, number];
  const today = partsIn(after, schedule.timeZone);
  // Walk forward day by day on the local calendar. A month (31 days) plus a margin always finds the next one.
  for (let i = 0; i < 40; i++) {
    const d = new Date(Date.UTC(today.year, today.month - 1, today.day + i));
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    const weekday = d.getUTCDay();
    const fits =
      schedule.repeat === "daily" ||
      (schedule.repeat === "weekdays" && weekday >= 1 && weekday <= 5) ||
      (schedule.repeat === "weekly" && weekday === schedule.weekday) ||
      (schedule.repeat === "monthly" && day === Math.min(schedule.day, daysIn(year, month)));
    if (!fits) continue;
    const at = zonedInstant(year, month, day, hour, minute, schedule.timeZone);
    if (at.getTime() > after.getTime()) return at;
  }
  return null;
}
