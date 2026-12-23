import { useCallback, useState } from "react";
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

/** The build the person has already been told this copy is too old for, on this device. */
const SEEN_KEY = "warpcore.tooOldNotNow";

function readSeen(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

/**
 * Whether this copy is too old to talk to its server (decisions §3's one exception): a newer build is on offer, and an
 * answer from the server failed this copy's schema. The tray says it; `fresh` marks the bell until the tray is opened,
 * once for each build.
 */
export function useTooOld(): { old: boolean; fresh: boolean; seen: () => void } {
  const newer = useNewerBuild();
  const { unreadable } = useAppStatus();
  const [seenFor, setSeenFor] = useState(readSeen);
  const old = newer !== null && unreadable;
  const seen = useCallback(() => {
    if (!old) return;
    setSeenFor(newer);
    try {
      localStorage.setItem(SEEN_KEY, newer!);
    } catch {
      // Not remembered: the bell says it again next visit.
    }
  }, [newer, old]);
  return { old, fresh: old && seenFor !== newer, seen };
}
