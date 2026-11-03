import { useSyncExternalStore } from "react";
import { breakpointFor, type Breakpoint } from "./layout";

type Viewport = { breakpoint: Breakpoint; landscape: boolean };

let cached: Viewport | null = null;

function read(): Viewport {
  const next = { breakpoint: breakpointFor(window.innerWidth), landscape: window.innerWidth >= window.innerHeight };
  // Return the same object while nothing changed, so React doesn't re-render on every resize tick.
  if (!cached || cached.breakpoint !== next.breakpoint || cached.landscape !== next.landscape) cached = next;
  return cached;
}

function subscribe(onChange: () => void) {
  window.addEventListener("resize", onChange);
  window.addEventListener("orientationchange", onChange);
  return () => {
    window.removeEventListener("resize", onChange);
    window.removeEventListener("orientationchange", onChange);
  };
}

export function useViewport(): Viewport {
  return useSyncExternalStore(subscribe, read, () => ({ breakpoint: "desktop", landscape: true }));
}
