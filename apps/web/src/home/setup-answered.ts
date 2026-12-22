/** On the device once the person hid the setup list, or finished it. */
export const SETUP_KEY = "warpcore.setupList";

/** Whether the list is gone for good: every step done, or hidden. */
export function setupAnswered(): boolean {
  try {
    return localStorage.getItem(SETUP_KEY) !== null;
  } catch {
    return false;
  }
}
