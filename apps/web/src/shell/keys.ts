import { useEffect, useRef } from "react";

/** What the keys that work from anywhere do. */
export type ShellKeyActions = {
  /** Cmd or Ctrl + comma. */
  settings: () => void;
  /** Cmd or Ctrl + backslash. */
  chatList: () => void;
  /** Cmd or Ctrl + K. */
  commands?: () => void;
  /** `/`, outside a field. */
  search?: () => void;
  /** `?`, outside a field. */
  keysList?: () => void;
};

/** The key the app's own shortcuts are held with, as the keyboard names it: Cmd on a Mac, Ctrl on Windows and Linux. */
export function modKey(): "Cmd" | "Ctrl" {
  if (typeof navigator === "undefined") return "Ctrl";
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform ?? "";
  return /mac|iphone|ipad/i.test(platform) ? "Cmd" : "Ctrl";
}

/** A place that takes typing, where `/` and `?` are letters. And a layer, which has keys of its own. */
function takesTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="searchbox"], [role="combobox"]')) return true;
  return target.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]') !== null;
}

/**
 * The keys that work from anywhere. Whatever has focus: Cmd or Ctrl + K opens the command menu,
 * Cmd or Ctrl + comma opens Settings, and Cmd or Ctrl + backslash shows or hides the chat list.
 * Outside a field and with no layer open: `/` goes to Search, and `?` opens the list of keys.
 * A key something on the page has already used (a doc's own Cmd + K, which makes a link) is left alone.
 */
export function useShellKeys(actions: ShellKeyActions) {
  const latest = useRef(actions);
  latest.current = actions;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.repeat) return;
      const held = event.metaKey || event.ctrlKey;
      let run: (() => void) | undefined;
      if (held && !event.shiftKey) {
        if (event.key === ",") run = latest.current.settings;
        else if (event.key === "\\") run = latest.current.chatList;
        else if (event.key === "k" || event.key === "K") run = latest.current.commands;
      } else if (!held && !takesTyping(event.target)) {
        if (event.key === "/") run = latest.current.search;
        else if (event.key === "?") run = latest.current.keysList;
      }
      if (!run) return;
      run();
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** The keys that move along a row of links, as the arrow keys do along a tab bar. Home and End jump. */
export function moveAlong(event: { key: string; currentTarget: HTMLElement; preventDefault: () => void }) {
  const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
  if (!step && event.key !== "Home" && event.key !== "End") return;
  const links = [...event.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")];
  if (!links.length) return;
  const at = links.indexOf(document.activeElement as HTMLElement);
  const next = event.key === "Home" ? 0 : event.key === "End" ? links.length - 1 : at < 0 ? 0 : (at + step + links.length) % links.length;
  links[next]!.focus();
  event.preventDefault();
}
