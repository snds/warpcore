/** What Find opens on: approved sources, or everything. Picked on the Safety page, and kept on this device like other view choices. */
export type Show = "approved" | "everything";
export const SHOW: Record<Show, string> = { approved: "Approved", everything: "Everything" };
export const SHOW_DOES: Partial<Record<Show, string>> = { everything: "Includes sources that have not been evaluated for security" };

const KEY = "warpcore.integrations.start-with";
export function startWith(): Show {
  try {
    return localStorage.getItem(KEY) === "everything" ? "everything" : "approved";
  } catch {
    return "approved";
  }
}
export function setStartWith(show: Show): void {
  try {
    localStorage.setItem(KEY, show);
  } catch {
    // Without storage, Find opens on what's approved.
  }
}
