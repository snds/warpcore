import { useState } from "react";
import { Button } from "@unicron/ui";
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
 * (./build-watch.ts); this is what's left to show when it hasn't, or it's been turned off.
 */
export function useNewerBuild(): string | null {
  return useBuildWatch().offered;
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
