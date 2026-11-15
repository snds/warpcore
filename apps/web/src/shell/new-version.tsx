import { useState } from "react";
import { useAppStatus } from "../chat/conversation-state";
import { useBuildWatch } from "./build-watch";

export { readAutoUpdate, saveAutoUpdate } from "./build-watch";

function assetsOfThisPage(): string {
  const found = [...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>('script[src*="/assets/"], link[rel="stylesheet"][href*="/assets/"]')];
  return found
    .map((el) => new URL(el instanceof HTMLScriptElement ? el.src : el.href).pathname)
    .sort()
    .join();
}

/** A short name for this build, from its script's hash. Null on a dev server, which has none. */
export function thisVersion(): string | null {
  return /\/assets\/[^,]*?-([^,/.]+)\.js/.exec(assetsOfThisPage())?.[1] ?? null;
}

/**
 * The newer build on offer, if there is one. The watch finds it and reloads for it in a quiet moment
 * (./build-watch.ts); what's left to show when it hasn't, or it's been turned off, is the mark on the
 * way into Settings (cross-app decisions §3): no banner, no toast, no strip.
 */
export function useNewerBuild(): string | null {
  return useBuildWatch().offered;
}

/** The build whose too-old banner the person put away, on this device. */
const NOT_NOW_KEY = "warpcore.tooOldNotNow";

function readNotNow(): string | null {
  try {
    return localStorage.getItem(NOT_NOW_KEY);
  } catch {
    return null;
  }
}

function saveNotNow(build: string) {
  try {
    localStorage.setItem(NOT_NOW_KEY, build);
  } catch {
    // Not remembered: it stays away for this visit only.
  }
}

/**
 * Whether this copy is too old to talk to its server (decisions §3's one exception, Warpcore U-04
 * channel 5): a newer build is on offer, and an answer from the server failed this copy's schema.
 * Not now puts it away for that build, on this device; a later build brings it back.
 */
export function shouldShowTooOld(newer: string | null, unreadable: boolean, notNowFor: string | null): boolean {
  return newer !== null && unreadable && notNowFor !== newer;
}

export function useTooOld(): { show: boolean; notNow: () => void } {
  const newer = useNewerBuild();
  const { unreadable } = useAppStatus();
  const [notNowFor, setNotNowFor] = useState(readNotNow);
  return {
    show: shouldShowTooOld(newer, unreadable, notNowFor),
    notNow: () => {
      if (!newer) return;
      saveNotNow(newer);
      setNotNowFor(newer);
    },
  };
}
