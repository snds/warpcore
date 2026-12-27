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

/** On the device once its own steps ("On this phone") are done, or hidden. */
export const PHONE_KEY = "warpcore.onThisPhone";

export function phoneAnswered(): boolean {
  try {
    return localStorage.getItem(PHONE_KEY) !== null;
  } catch {
    return false;
  }
}
