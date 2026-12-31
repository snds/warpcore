import { useEffect, useState } from "react";
import { WindowControls, type AppFrameWindowControls } from "@unicron/ui";

/**
 * The desktop app's window, whose title bar this page draws (Unicron `AppFrame windowControls`). The shell
 * (apps/desktop/src-tauri/src/window.rs) names the computer before the page runs, and answers one command. It
 * gives any page that doesn't ask, such as a sign-in, a bar of its own with the way back here.
 */
type Shell = {
  __WARPCORE_WINDOW__?: AppFrameWindowControls;
  __TAURI_INTERNALS__?: { invoke: (command: string, args: Record<string, unknown>) => Promise<unknown> };
};
type WindowAsk = "claim" | "drag" | "minimize" | "zoom" | "close" | "maximized" | "light" | "dark" | "system";

/** Whose window buttons to clear, or undefined in a browser and in a desktop app from before this. */
export const windowControls = (): AppFrameWindowControls | undefined => (window as Shell).__WARPCORE_WINDOW__;

/** Answers whether the window fills the screen. A refusal changes nothing. */
const ask = (what: WindowAsk): Promise<boolean> =>
  (window as Shell).__TAURI_INTERNALS__?.invoke("window_controls", { what }).then(Boolean, () => false) ?? Promise.resolve(false);

/** The rows that move the window, as a title bar would. The frame itself is the strip a phone-width window has. */
const ROWS = '[data-slot="title-row"], [data-slot="app-frame-sidebar-head"], [data-slot="app-frame-focus"]';
const PRESSED = 'a, button, input, textarea, select, label, summary, [role="button"], [role="menuitem"], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

function movesWindow(target: EventTarget | null): boolean {
  if (!(target instanceof Element) || target.closest(PRESSED)) return false;
  // The rail's top row has no box of its own: it is the nav's padding.
  return target.matches('[data-slot="app-frame"], [data-slot="app-frame-sidebar"]') || target.closest(ROWS) !== null;
}

/** Before the first draw: takes the title bar, and lets its rows move the window. */
export function startDesktopWindow(): void {
  if (!windowControls()) return;
  void ask("claim");
  document.addEventListener("mousedown", (event) => {
    if (event.button !== 0 || !movesWindow(event.target)) return;
    // No text selection from a drag.
    event.preventDefault();
    void ask(event.detail === 2 ? "zoom" : "drag");
  });
}

/** The window follows the light or dark chosen here, so a sign-in it shows next does too, if it can. */
export function matchDesktopWindow(theme: "light" | "dark" | "system"): void {
  if (windowControls()) void ask(theme);
}

/** Windows' three buttons. A Mac draws its own. */
export function DesktopWindowControls() {
  const windows = windowControls() === "windows";
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!windows) return;
    const read = () => void ask("maximized").then(setMaximized);
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, [windows]);
  if (!windows) return null;
  return <WindowControls maximized={maximized} onMinimize={() => void ask("minimize")} onToggleMaximize={() => void ask("zoom")} onClose={() => void ask("close")} />;
}
