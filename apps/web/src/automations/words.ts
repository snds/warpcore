import type { Automation, AutomationKind, Schedule } from "@warpcore/contracts";

export const KIND_WORDS: Record<AutomationKind, string> = { reminder: "Reminder", checkin: "Check-in", task: "Scheduled task", watch: "Watch" };

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "09:00" as this device shows times: "9:00 AM" or "09:00". */
export function clockWords(time: string): string {
  const [h, m] = time.split(":").map(Number) as [number, number];
  return new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

/** A moment as a short date and time on this device: "Dec 20, 9:00 AM". */
export function momentWords(at: string | Date): string {
  const d = typeof at === "string" ? new Date(at) : at;
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

/** How often, in plain words: "Once, Dec 20, 9:00 AM", "Every weekday at 8:00 AM", "Monthly on the 1st at 9:00 AM". */
export function scheduleWords(schedule: Schedule): string {
  switch (schedule.repeat) {
    case "once":
      return `Once, ${momentWords(schedule.at)}`;
    case "daily":
      return `Every day at ${clockWords(schedule.time)}`;
    case "weekdays":
      return `Every weekday at ${clockWords(schedule.time)}`;
    case "weekly":
      return `Every ${WEEKDAYS[schedule.weekday]} at ${clockWords(schedule.time)}`;
    case "monthly":
      return `Monthly on the ${ordinal(schedule.day)} at ${clockWords(schedule.time)}`;
  }
}

/** The one line under an automation's title: its schedule, then when it runs next or that it's off or done. */
export function nextWords(automation: Automation): string {
  if (!automation.enabled) return "Paused";
  // A one-time schedule already says when; "Next" would repeat it.
  if (automation.nextRunAt) return automation.schedule.repeat === "once" ? "Scheduled" : `Next ${momentWords(automation.nextRunAt)}`;
  return automation.lastRunAt ? `Done ${momentWords(automation.lastRunAt)}` : "Not scheduled";
}
