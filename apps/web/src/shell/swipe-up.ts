import { useRef, type MouseEvent, type PointerEvent } from "react";

/** How far up a finger must travel on a button before it counts as a swipe, not a tap. */
const SWIPE_UP = 24;

/**
 * A swipe up on a button: the finger travels up past `SWIPE_UP`, more up than sideways. The click
 * the lift makes is swallowed, so the swipe doesn't also tap. Spread onto the button.
 */
export function useSwipeUp(onSwipe: () => void) {
  const start = useRef<{ id: number; x: number; y: number } | null>(null);
  const swiped = useRef(false);
  return {
    onPointerDown: (event: PointerEvent) => {
      start.current = event.isPrimary ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
      swiped.current = false;
    },
    onPointerMove: (event: PointerEvent) => {
      const s = start.current;
      if (!s || s.id !== event.pointerId || swiped.current) return;
      const up = s.y - event.clientY;
      if (up > SWIPE_UP && up > Math.abs(event.clientX - s.x)) {
        swiped.current = true;
        start.current = null;
        onSwipe();
      }
    },
    onPointerUp: () => {
      start.current = null;
    },
    onPointerCancel: () => {
      start.current = null;
    },
    onClickCapture: (event: MouseEvent) => {
      if (!swiped.current) return;
      swiped.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
