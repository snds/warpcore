import { useEffect, useState } from "react";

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
 * Keeps the browser's own bar, and a phone's status bar, the colour of the app's header. The script
 * in index.html does this before anything paints; this keeps it right as the theme changes.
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

/** Unicron themes by the `dark` class on <html> (docs/05-consuming.md §4). */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(stored);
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
  return [theme, setTheme] as const;
}
