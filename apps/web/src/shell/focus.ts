/**
 * A control that was focused went away: Send became Stop, a row was archived, a menu's row was
 * removed. The browser drops focus to the page then, and a keyboard or screen reader starts over from
 * the top. This puts it somewhere sensible instead, only if it really was lost.
 */
export function refocusIfLost(target: HTMLElement | null | undefined) {
  const active = document.activeElement;
  if (!target || (active && active !== document.body && active.isConnected)) return;
  target.focus({ preventScroll: true });
}

/** After React has put the screen right: the next frame, by when a closed menu has given focus back. */
export function refocusSoon(target: () => HTMLElement | null | undefined) {
  requestAnimationFrame(() => setTimeout(() => refocusIfLost(target()), 0));
}
