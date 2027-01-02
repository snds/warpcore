import { useLayoutEffect, useRef, type MouseEvent } from "react";

/** The row that was pressed, and how far down the screen it stood. */
type Place = { href: string; y: number };

function placeKept(): Place | null {
  const state: unknown = window.history.state;
  const place = typeof state === "object" && state !== null && "place" in state ? state.place : null;
  return typeof place === "object" && place !== null && "href" in place && "y" in place ? (place as Place) : null;
}

const rowFor = (list: HTMLElement, href: string) => [...list.querySelectorAll<HTMLAnchorElement>("a[href]")].find((it) => it.getAttribute("href") === href);

function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let at = el.parentElement; at; at = at.parentElement) if (at.scrollHeight > at.clientHeight && /auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  return null;
}

/** How long the list has to settle: its rows arrive, and the frame measures its bars. */
const SETTLES_MS = 1500;

/**
 * Back to a list is where it was left: the row that was opened stands where it stood. Kept on the list's own step of the
 * history, so only Back finds it, and coming to the list anew starts at its top. The row is held there while the list
 * settles, or until the person moves it.
 */
export function useKeptPlace() {
  const list = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const place = placeKept();
    if (!place) return;
    const until = performance.now() + SETTLES_MS;
    let frame = 0;
    const hold = () => {
      const row = list.current && rowFor(list.current, place.href);
      const scroller = row && scrollerOf(row);
      if (row && scroller) scroller.scrollTop += row.getBoundingClientRect().top - place.y;
      if (performance.now() < until) frame = requestAnimationFrame(hold);
    };
    const letGo = () => cancelAnimationFrame(frame);
    const signs = ["pointerdown", "wheel", "keydown"] as const;
    for (const sign of signs) window.addEventListener(sign, letGo, { passive: true });
    hold();
    return () => {
      letGo();
      for (const sign of signs) window.removeEventListener(sign, letGo);
    };
  }, []);
  const onClickCapture = (event: MouseEvent<HTMLElement>) => {
    const row = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
    const href = row?.getAttribute("href");
    if (!row || !href) return;
    const state: unknown = window.history.state;
    window.history.replaceState({ ...(typeof state === "object" ? state : null), place: { href, y: row.getBoundingClientRect().top } satisfies Place }, "");
  };
  return { ref: list, onClickCapture };
}
