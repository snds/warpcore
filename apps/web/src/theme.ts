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

/** Unicron themes by the `dark` class on <html> (docs/05-consuming.md §4). */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(stored);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => document.documentElement.classList.toggle("dark", theme === "dark" || (theme === "system" && mq.matches));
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
