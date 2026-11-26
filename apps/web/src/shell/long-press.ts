import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";

/** How long a finger rests before it counts as a long press, and how far it may drift (coverage canvas, decision 3). */
export const LONG_PRESS_MS = 500;
const DRIFT_PX = 10;

export type LongPressHandlers = {
  onPointerDown: (event: ReactPointerEvent) => void;
  onPointerMove: (event: ReactPointerEvent) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onContextMenu: (event: React.MouseEvent) => void;
  onClickCapture: (event: React.MouseEvent) => void;
};

/**
 * A long press with a finger (decision 3: on a phone, long-press opens a row's or a message's menu; swipe stays
 * for Pin and Archive). It fires once the finger has rested `LONG_PRESS_MS` without drifting, or on the
 * browser's own long-press (`contextmenu`, which Android sends). The tap that ends it never opens the link
 * under it. A mouse and a pen are left alone: they have the row's ⋯ button. Off when `onLongPress` is undefined.
 */
export function useLongPress(onLongPress: (() => void) | undefined): LongPressHandlers | Record<string, never> {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const latest = useRef(onLongPress);
  latest.current = onLongPress;

  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  };
  useEffect(() => stop, []);

  if (!onLongPress) return {};
  const fire = () => {
    stop();
    fired.current = true;
    navigator.vibrate?.(10);
    latest.current?.();
  };
  return {
    onPointerDown: (event) => {
      if (event.pointerType !== "touch") return;
      fired.current = false;
      start.current = { x: event.clientX, y: event.clientY };
      timer.current = setTimeout(fire, LONG_PRESS_MS);
    },
    onPointerMove: (event) => {
      if (!start.current) return;
      if (Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > DRIFT_PX) stop();
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onContextMenu: (event) => {
      // Android's long-press arrives as a contextmenu; a mouse's right click keeps the browser's own menu.
      if (!start.current && !fired.current) return;
      event.preventDefault();
      if (!fired.current) fire();
    },
    onClickCapture: (event) => {
      if (!fired.current) return;
      fired.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
