import { useCallback, useState } from "react";
import { useHeard } from "./follow/heard";

export type TextSize = "small" | "default" | "large";
const KEY = "warpcore.textSize";

/** What the page's root is set to. Unicron's type and spacing are in rem, so everything grows together and nothing overlaps. */
const SCALE: Record<TextSize, string> = { small: "93.75%", default: "", large: "112.5%" };

export const isTextSize = (value: unknown): value is TextSize => value === "small" || value === "default" || value === "large";

function stored(): TextSize {
  try {
    const value = localStorage.getItem(KEY);
    if (isTextSize(value)) return value;
  } catch {
    // Private mode or blocked storage: the default.
  }
  return "default";
}

/** The script in index.html does the same before anything paints; e2e/settings.e2e.ts holds the two together. */
export function applyTextSize(size: TextSize) {
  const root = document.documentElement;
  root.style.fontSize = SCALE[size];
  root.dataset.textSize = size;
}

/** How big Warpcore's text is, on this device. A pick applies at once. */
export function useTextSize() {
  const [size, setSize] = useState(stored);
  useHeard(useCallback(() => setSize(stored()), []));
  return [
    size,
    (next: TextSize) => {
      setSize(next);
      applyTextSize(next);
      try {
        localStorage.setItem(KEY, next);
      } catch {
        // Not saved; the choice still applies for this visit.
      }
    },
  ] as const;
}
