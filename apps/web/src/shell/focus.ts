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

/** How long something that loads again may take to come back. */
const AGAIN_MS = 1_500;

/** Back to what opened the screen just left, once it's drawn again. A press or a focus elsewhere meanwhile wins. */
export function refocusWhenBack(target: () => HTMLElement | null | undefined) {
  const until = Date.now() + AGAIN_MS;
  const look = () => {
    const found = target();
    if (found) return refocusIfLost(found);
    if (Date.now() < until) setTimeout(look, 50);
  };
  requestAnimationFrame(() => setTimeout(look, 0));
}

/** After React has put the screen right: the next frame, by when a closed menu has given focus back. */
export function refocusSoon(target: () => HTMLElement | null | undefined) {
  requestAnimationFrame(() => setTimeout(() => refocusIfLost(target()), 0));
}
