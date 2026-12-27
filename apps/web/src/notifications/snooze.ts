import { clockTime } from "../shell/format";
import type { TrayItem } from "./tray-state";

/** Morning is 9:00, tonight 8:00 PM, on the device's own clock. */
const MORNING = 9;
const EVENING = 20;
const HOUR = 3_600_000;

const dayAt = (from: Date, days: number, hour: number) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + days, hour);
const daysTo = (at: Date, now: Date) => Math.round((dayAt(at, 0, 12).getTime() - dayAt(now, 0, 12).getTime()) / (24 * HOUR));

/** The day something is due, as it ends a title: "Linear signs out" + "today", "tomorrow", "Friday", "Dec 31". */
export function dueWords(due: string, now = new Date()): string {
  const at = new Date(due);
  const days = daysTo(at, now);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  if (days < 7) return at.toLocaleDateString("en-US", { weekday: "long" });
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** A time ahead, short: "2:00 PM" today, "Thu 9:00 AM" this week, "Dec 31, 9:00 AM" after. */
export function laterWords(when: string | Date, now = new Date()): string {
  const at = new Date(when);
  const days = daysTo(at, now);
  if (days <= 0) return clockTime(at);
  if (days < 7) return `${at.toLocaleDateString("en-US", { weekday: "short" })} ${clockTime(at)}`;
  return `${at.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${clockTime(at)}`;
}

export type SnoozeOption = { label: string; at: Date };

const inAnHour = (now: Date): SnoozeOption => ({ label: "In 1 hour", at: new Date(now.getTime() + HOUR) });
const tonight = (now: Date): SnoozeOption => ({ label: "Tonight", at: dayAt(now, 0, EVENING) });
const tomorrow = (now: Date): SnoozeOption => ({ label: "Tomorrow", at: dayAt(now, 1, MORNING) });
/** The Monday after this one, wherever in the week it is. */
const nextWeek = (now: Date): SnoozeOption => ({ label: "Next week", at: dayAt(now, ((8 - now.getDay()) % 7) || 7, MORNING) });

/** What's worth offering, by what it's about: nothing broken waits for next week. */
const FOR_KIND: Partial<Record<TrayItem["kind"], ((now: Date) => SnoozeOption)[]>> = {
  models: [inAnHour, tomorrow],
  automation: [inAnHour, tomorrow, nextWeek],
  update: [inAnHour, tonight, tomorrow],
};

/**
 * When a notification can come back. With a deadline the choices count back from it, and none passes it; without one
 * they count from now. A choice already past, or at the same time as the one before, drops out.
 */
export function snoozeOptions(item: Pick<TrayItem, "kind" | "dueAt">, now = new Date()): SnoozeOption[] {
  const due = item.dueAt ? new Date(item.dueAt) : null;
  const all = due
    ? [{ label: "Day before", at: dayAt(due, -1, MORNING) }, { label: "1 hour before", at: new Date(due.getTime() - HOUR) }, tomorrow(now)]
    : (FOR_KIND[item.kind] ?? [inAnHour, tonight, tomorrow, nextWeek]).map((make) => make(now));
  const seen = new Set<number>();
  return all.filter(({ at }) => {
    if (at <= now || (due && at >= due) || seen.has(at.getTime())) return false;
    seen.add(at.getTime());
    return true;
  });
}
