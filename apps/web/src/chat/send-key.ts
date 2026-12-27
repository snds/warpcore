/**
 * What sends a message, on this device: Return, Cmd or Ctrl + Return, or (on a touch keyboard, which has no Cmd)
 * only the Send button. The names are Unicron's Composer's own.
 */
export type SendKey = "enter" | "mod-enter" | "none";
const KEY = "warpcore.sendKey";

export const onTouch = () => window.matchMedia("(pointer: coarse)").matches;

/** The two choices this device can make: a touch keyboard has no Cmd, and a desktop always has a key that sends. */
export const sendKeys = (touch: boolean): SendKey[] => (touch ? ["enter", "none"] : ["enter", "mod-enter"]);

/** On a touch keyboard Return makes a line unless the person says otherwise; elsewhere it sends. */
export function readSendKey(touch = onTouch()): SendKey {
  try {
    const value = localStorage.getItem(KEY);
    const known = sendKeys(touch).find((key) => key === value);
    if (known) return known;
  } catch {
    // Private mode or blocked storage: the default.
  }
  return touch ? "none" : "enter";
}

export function saveSendKey(key: SendKey) {
  try {
    localStorage.setItem(KEY, key);
  } catch {
    // Not saved: the next chat goes back to the default.
  }
}
