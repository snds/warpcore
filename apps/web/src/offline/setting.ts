import { useSyncExternalStore } from "react";
import type { Session } from "@warpcore/contracts";

/**
 * Settings, General, "Keep offline": every chat, note and screen kept on this device, not only what was
 * opened. This half loads with the app, so it stays small; the work is in ./catch-up.ts, loaded when it's on.
 */
const KEY = "warpcore.keepOffline";

export type Kept =
  | { state: "idle" }
  | { state: "saving"; done: number; total: number }
  /** `bytes` is all this device holds for Warpcore. Null when the browser won't say. */
  | { state: "saved"; bytes: number | null }
  /** The device has no room for the rest. */
  | { state: "full" };

let kept: Kept = { state: "idle" };
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const keptNow = () => kept;
export function sayKept(next: Kept) {
  kept = next;
  tell();
}

/** Opened from the Home Screen or as an app: no browser bar around it. */
export function installed(): boolean {
  if (typeof window === "undefined") return false;
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone;
  return standalone === true || window.matchMedia?.("(display-mode: standalone)").matches === true;
}

/** Until the person picks: on in the installed app, off in a browser tab, which may be someone else's computer. */
export function keepsOffline(): boolean {
  try {
    const picked = localStorage.getItem(KEY);
    if (picked) return picked === "on";
  } catch {
    // Storage refused, as in a private window: nothing could be kept either.
    return false;
  }
  return installed();
}

/** The newest list of chats, so turning it on has something to start from. */
let newest: Session[] | null = null;

export function setKeepsOffline(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // A private window. It stays off.
  }
  sayKept({ state: "idle" });
  if (on) start(true);
  else void import("./catch-up").then((m) => m.letGo(), () => {});
}

/** The server's list of chats just arrived: whatever changed is fetched, when this device keeps everything. */
export function chatsArrived(list: Session[]) {
  newest = list;
  if (keepsOffline()) start(false);
}

function start(now: boolean) {
  const list = newest;
  // A file that doesn't load, or a lost connection: the next list tries again.
  if (list) void import("./catch-up").then((m) => m.catchUp(list, now), () => {});
}

export const useKeepsOffline = () => useSyncExternalStore(listen, keepsOffline, () => false);
export const useKept = () => useSyncExternalStore(listen, keptNow, keptNow);
