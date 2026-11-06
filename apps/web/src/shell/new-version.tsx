import { useEffect, useState } from "react";
import { Button } from "@unicron/ui";

/** How often to look while the app stays open and in view. */
const CHECK_MS = 10 * 60 * 1000;

const ASSET = /<(?:script|link)\b[^>]*?\b(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g;

/** The hashed files a page loads, which change exactly when a build does. */
export function assetsIn(html: string): string {
  return [...html.matchAll(ASSET)].map((m) => m[1]).sort().join();
}

function assetsOfThisPage(): string {
  const found = [...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>('script[src*="/assets/"], link[rel="stylesheet"][href*="/assets/"]')];
  return found
    .map((el) => new URL(el instanceof HTMLScriptElement ? el.src : el.href).pathname)
    .sort()
    .join();
}

/** The newer build on offer, if there is one. It never reloads by itself: someone may be mid-task. */
function useNewerBuild(): string | null {
  const [newer, setNewer] = useState<string | null>(null);

  useEffect(() => {
    const running = assetsOfThisPage();
    if (!running) return; // A dev server has no hashed files to compare.

    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/", { cache: "no-store" });
        if (!response.ok) return;
        const offered = assetsIn(await response.text());
        // No hashed files means it wasn't our page, which is what an expired sign-in returns.
        if (offered && offered !== running) setNewer(offered);
      } catch {
        // Offline, or signed out. Look again later.
      }
    };

    void check();
    const timer = setInterval(() => void check(), CHECK_MS);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, []);

  return newer;
}

/** Says a new version is ready, and leaves the timing to the reader. Drafts and running replies survive a reload. */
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
