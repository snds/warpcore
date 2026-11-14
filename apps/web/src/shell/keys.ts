import { useEffect, useRef } from "react";

/**
 * The keys that work from anywhere, whatever has focus: Cmd or Ctrl + comma opens Settings, and
 * Cmd or Ctrl + backslash shows or hides the chat list.
 */
export function useShellKeys(actions: { settings: () => void; chatList: () => void }) {
  const latest = useRef(actions);
  latest.current = actions;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.repeat) return;
      if (event.key === ",") latest.current.settings();
      else if (event.key === "\\") latest.current.chatList();
      else return;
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
