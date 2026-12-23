import type { Session } from "@warpcore/contracts";

/** How far this device has read each conversation, as the `seq` of the newest message it has shown. */
export type ReadPositions = Record<string, number>;

const KEY = "warpcore.read";

export function readPositions(): ReadPositions | null {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "null") as unknown;
    return stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as ReadPositions) : null;
  } catch {
    return null;
  }
}

export function savePositions(positions: ReadPositions) {
  try {
    localStorage.setItem(KEY, JSON.stringify(positions));
  } catch {
    // A private window can refuse storage. This lasts as long as the page does.
  }
}

/** A device's first look starts with everything read: what came before it isn't news. */
const allRead = (sessions: Session[]): ReadPositions => Object.fromEntries(sessions.map((s) => [s.id, s.lastSeq]));

/** This many new to the device at once is history arriving, such as a phone's chats after signing in to a server, not news. */
const HISTORY = 10;
export function seen(sessions: Session[], positions: ReadPositions | null): ReadPositions {
  const fresh = sessions.filter((s) => positions?.[s.id] === undefined);
  return !positions || fresh.length > HISTORY ? { ...allRead(fresh), ...positions } : positions;
}

/** One the device has never seen counts as unread once it's had its first look, as it came from another device. */
export const isUnread = (session: Session, positions: ReadPositions) => session.lastSeq > (positions[session.id] ?? 0);
