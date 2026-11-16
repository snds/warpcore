import { formatListCount, formatNavCount } from "@unicron/ui";

/**
 * How the app writes numbers, times and lines of facts, in one place, so a row in Tasks, Docs, Chat
 * and Search says the same thing the same way.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * A count shown as data, in an overline, a chip or a badge: three digits (`007`, `012`, `146`), a comma from 1,000.
 * Unicron's own rule since 1.1 (Unicron 13, the cross-app settlement). A count in a sentence is a plain number.
 */
export function count(n: number): string {
  return formatListCount(Math.max(0, Math.floor(n)));
}

/** A count on a mark at an icon's corner: two digits, as Figma draws a badge, and `99+` past them (Unicron's `cap`). */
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

/** `now`, `4m`, `3h`, `2d`, then a date (`Nov 9`): a row has room for very little. */
export function ago(at: string, now = Date.now()): string {
  const since = now - new Date(at).getTime();
  if (since < MINUTE) return "now";
  if (since < HOUR) return `${Math.floor(since / MINUTE)}m`;
  if (since < DAY) return `${Math.floor(since / HOUR)}h`;
  if (since < 7 * DAY) return `${Math.floor(since / DAY)}d`;
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const two = (n: number) => String(n).padStart(2, "0");

/** How long something has run, as a clock: `04:12`, and `1:04:12` past an hour. */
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

/** A meta line: facts with ` // ` between them. A missing fact is left out, with its separator. */
export function meta(...facts: (string | number | null | undefined | false)[]): string {
  return facts.filter((fact) => fact !== null && fact !== undefined && fact !== false && fact !== "").join(" // ");
}

const RISK_WORD = { 1: "Low risk", 2: "Medium risk", 3: "Higher risk" } as const;

/** A download source's risk, in words: what `sourceRisk` counts from 1 to 3. */
export function riskWord(risk: 1 | 2 | 3): string {
  return RISK_WORD[risk];
}
