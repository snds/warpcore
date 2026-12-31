import { useCallback, useEffect, useState } from "react";
import { useHeard } from "./follow/heard";
import { matchDesktopWindow } from "./shell/desktop-window";

export type Theme = "light" | "dark" | "system";
const KEY = "warpcore.theme";

function stored(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch {
    // Private mode or blocked storage: fall back to the system setting.
  }
  return "system";
}

/**
 * A colour as plain hex, whatever form the token is in. The tokens are oklch, which a browser's page
 * can use but a phone's status bar may not read. Falls back to the colour as given.
 */
export function toHex(color: string): string {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!context) return color;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((v) => (v ?? 0).toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Keeps the browser's own bar, and a phone's status bar, the colour of the app's ground
 * (`--c-app-frame-edge`, which Unicron 1.0 points at the ground). The script in index.html does this
 * before anything paints; this keeps it right as the ground changes.
 */
function matchBrowserChrome(dark: boolean) {
  const root = document.documentElement;
  root.style.colorScheme = dark ? "dark" : "light";
  // The script's stand-in until the stylesheet arrived. From here the stylesheet decides.
  root.style.backgroundColor = "";
  const color = getComputedStyle(root).getPropertyValue("--c-app-frame-edge").trim();
  if (!color) return;
  const hex = toHex(color);
  for (const tag of document.querySelectorAll('meta[name="theme-color"]')) {
    tag.removeAttribute("media");
    tag.setAttribute("content", hex);
  }
}

/**
 * Unicron has two axes on <html> (its docs/05-consuming.md §4). The app is `data-theme="warpcore"`, set
 * once in index.html: nothing here touches it. The ground is this hook's: the `dark` class is graphite,
 * no class is stone. The stored choice stays light, dark or system.
 */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(stored);
  useHeard(useCallback(() => setTheme(stored()), []));
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && mq.matches);
      document.documentElement.classList.toggle("dark", dark);
      matchBrowserChrome(dark);
    };
    apply();
    mq.addEventListener("change", apply);
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      // Not saved; the choice still applies for this visit.
    }
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => matchDesktopWindow(theme), [theme]);
  return [theme, setTheme] as const;
}
