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
 * Keeps the browser's own bar, and a phone's status bar, the colour of the app's header. The tags in
 * index.html follow the system's theme, which the app's toggle can overrule.
 */
function matchBrowserChrome() {
  const color = getComputedStyle(document.documentElement).getPropertyValue("--c-app-frame-edge").trim();
  if (!color) return;
  for (const tag of document.querySelectorAll('meta[name="theme-color"]')) tag.setAttribute("content", color);
}

/** Unicron themes by the `dark` class on <html> (docs/05-consuming.md §4). */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(stored);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.classList.toggle("dark", theme === "dark" || (theme === "system" && mq.matches));
      matchBrowserChrome();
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
