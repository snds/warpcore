import { formatListCount, formatNavCount } from "@unicron/ui";

/**
 * How the app writes numbers, times and lines of facts, in one place, so a row in Tasks, Docs, Chat
 * and Search says the same thing the same way.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * A count shown as data, in an overline, a chip or a badge: plain digits (`7`, `12`, `146`), a comma from 1,000.
 * Unicron's rule since 2.0, which dropped the zero padding.
 */
export function count(n: number): string {
  return formatListCount(Math.max(0, Math.floor(n)));
}

/** A count on a mark at an icon's corner: plain digits, and `99+` past them (Unicron's `cap`). */
export function markCount(n: number): string {
  return formatNavCount(Math.max(0, Math.floor(n)), { cap: true });
}

/**
 * A count of a list the server caps (the newest 200 tasks, 100 chats). At the cap there may be
 * more, so it says `200+` and never a bare number.
 */
export function cappedCount(n: number, cap: number): string {
  return n >= cap ? `${count(cap)}+` : count(n);
}

const two = (n: number) => String(n).padStart(2, "0");

/**
 * A time of day on the person's own clock: `7:14 AM` where clocks have a.m. and p.m., `07:14` where they
 * don't. Plain text, never a 24-hour or mono clock by rule (page review issue 9). Every time the app shows
 * goes through here.
 */
const CLOCK = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
export const clockTime = (at: Date | string | number): string => CLOCK.format(new Date(at));

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/**
 * When, in a row, by the rule the four apps share (Warpcore 32): the clock time today (`2:26 PM`), the weekday this
 * week (`Mon`), the date before that (`Nov 9`), with the year once it isn't this one (`Nov 9, 2025`). Local time.
 * How long ago goes in the row's tooltip (`ageWords`).
 */
export function rowTime(at: string, now = Date.now()): string {
  const when = new Date(at);
  const today = new Date(now);
  const days = Math.round((dayStart(today) - dayStart(when)) / DAY);
  if (days <= 0) return clockTime(when);
  if (days < 7) return when.toLocaleDateString("en-US", { weekday: "short" });
  if (when.getFullYear() === today.getFullYear()) return when.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return when.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** How long ago, in words, for the tooltip beside a row's time: `just now`, `5 minutes ago`, `3 hours ago`, `2 days ago`. */
export function ageWords(at: string, now = Date.now()): string {
  const since = Math.max(0, now - new Date(at).getTime());
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  if (since < MINUTE) return "just now";
  if (since < HOUR) return say(Math.floor(since / MINUTE), "minute");
  if (since < DAY) return say(Math.floor(since / HOUR), "hour");
  return say(Math.floor(since / DAY), "day");
}

/** How long something has run, as a clock: `04:12`, and `1:04:12` past an hour. */
/** How long something has run, in whole minutes, never a mono clock (page review, shared fix 9): `4 min`. */
export const runMinutes = (ms: number): string => `${Math.max(1, Math.round(ms / 60_000))} min`;

export function runClock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  const rest = `${two(Math.floor((seconds % 3600) / 60))}:${two(seconds % 60)}`;
  return hours ? `${hours}:${rest}` : rest;
}

/** Time left: `MM:SS` with a leading zero, then `45 S` under a minute. */
export function countdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  if (seconds < 60) return `${two(seconds)} S`;
  return `${two(Math.floor(seconds / 60))}:${two(seconds % 60)}`;
}

/** A meta line: facts with ` · ` between them. A missing fact is left out, with its separator. */
export function meta(...facts: (string | number | null | undefined | false)[]): string {
  return facts.filter((fact) => fact !== null && fact !== undefined && fact !== false && fact !== "").join(" · ");
}

const RISK_WORD = { 1: "Low risk", 2: "Medium risk", 3: "Higher risk" } as const;

/** A download source's risk, in words: what `sourceRisk` counts from 1 to 3. */
export function riskWord(risk: 1 | 2 | 3): string {
  return RISK_WORD[risk];
}

/** A count and its noun, the noun singular at one: `1 file`, `3 files`. Pass `many` when the plural isn't the noun plus s. */
export function counted(n: number, one: string, many = `${one}s`): string {
  return `${count(n)} ${Math.floor(n) === 1 ? one : many}`;
}
