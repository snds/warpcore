import { useEffect, useState } from "react";
import { Button } from "@unicron/ui";

/** How often to look while the app stays open and in view. */
const CHECK_MS = 10 * 60 * 1000;
const AUTO_KEY = "warpcore.autoUpdate";
const RELOADED_FOR_KEY = "warpcore.reloadedFor";

const SCRIPT = /<script\b[^>]*?\bsrc="(\/assets\/[^"]+\.js)"/g;
const STYLESHEET = /<link\b(?=[^>]*\brel="stylesheet")[^>]*?\bhref="(\/assets\/[^"]+\.css)"/g;

/**
 * The hashed files a page loads, which change exactly when a build does. The same two kinds this page
 * counts below: a build can also list files to preload, which never show as scripts in the running
 * page, and counting them makes every device think it's out of date, and reload.
 */
export function assetsIn(html: string): string {
  return [...html.matchAll(SCRIPT), ...html.matchAll(STYLESHEET)].map((m) => m[1]).sort().join();
}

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

/** Updating by itself is on unless turned off. */
export function readAutoUpdate(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveAutoUpdate(on: boolean) {
  try {
    localStorage.setItem(AUTO_KEY, on ? "on" : "off");
  } catch {
    // Not remembered. It goes back to the default next time.
  }
}

/**
 * Whether reloading now would cost nothing. Drafts are saved and running replies resume, but a key
 * being typed into settings isn't saved anywhere, and being reloaded mid-sentence is just rude.
 */
function safeToReload(): boolean {
  const active = document.activeElement;
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return false;
  if (active instanceof HTMLElement && active.isContentEditable) return false;
  // Settings and Spend are pages of forms now, where they were a sheet: a key or a cap half typed there is saved nowhere either.
  if (/^\/(settings|spend)(\/|$)/.test(window.location.pathname)) return false;
  return !document.querySelector('[role="dialog"]');
}

/** Once per build: if a reload somehow doesn't land on it, the banner takes over rather than a loop. */
function reloadOnceFor(offered: string): boolean {
  try {
    if (sessionStorage.getItem(RELOADED_FOR_KEY) === offered) return false;
    sessionStorage.setItem(RELOADED_FOR_KEY, offered);
  } catch {
    // With no storage there's no way to tell a loop from an update. The banner can do it.
    return false;
  }
  window.location.reload();
  return true;
}

/**
 * The newer build on offer, if there is one. Coming back to the app is when it updates by itself: the
 * screen was out of view, so nothing moves under anyone. While it's in view, it only says so.
 */
export function useNewerBuild(): string | null {
  const [newer, setNewer] = useState<string | null>(null);

  useEffect(() => {
    const running = assetsOfThisPage();
    if (!running) return; // A dev server has no hashed files to compare.

    const check = async (returned: boolean) => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/", { cache: "no-store" });
        if (!response.ok) return;
        const offered = assetsIn(await response.text());
        // No hashed files means it wasn't our page, which is what an expired sign-in returns.
        if (!offered || offered === running) return;
        if (returned && readAutoUpdate() && safeToReload() && reloadOnceFor(offered)) return;
        setNewer(offered);
      } catch {
        // Offline, or signed out. Look again later.
      }
    };

    const onReturn = () => void check(true);
    const onFocus = () => void check(false);
    void check(true);
    const timer = setInterval(() => void check(false), CHECK_MS);
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("pageshow", onReturn);
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("pageshow", onReturn);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  return newer;
}

/** Says a new version is ready, when it hasn't updated by itself or it's been turned off. */
export function NewVersionBanner() {
  const newer = useNewerBuild();
  const [dismissed, setDismissed] = useState<string | null>(null);
  if (!newer || newer === dismissed) return null;

  return (
    <div role="status" className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted px-3 py-2 text-sm frame-tight:hidden">
      <p className="min-w-0 flex-1">A new version of Warpcore is ready.</p>
      <Button variant="ghost" size="sm" onClick={() => setDismissed(newer)}>
        Not now
      </Button>
      <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
        Reload
      </Button>
    </div>
  );
}
