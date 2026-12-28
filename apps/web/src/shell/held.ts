import { useCallback, useEffect, useRef, useState } from "react";

/** How long an answer waits before it goes, so Undo can take it back (Ask Row, synapse#262). */
export const UNDO_MS = 5_000;

/**
 * An answer pressed on Home: it shows at once and goes when the undo time is up, or straight away if the row goes
 * first, so it's never lost. `send` rejects when it didn't go, and the question opens again.
 */
export function useHeld<T>(send: (value: T) => Promise<unknown>) {
  const [held, setHeld] = useState<{ value: T; sent: boolean } | null>(null);
  const pending = useRef<{ value: T; timer: ReturnType<typeof setTimeout> } | null>(null);
  const latest = useRef(send);
  latest.current = send;
  useEffect(
    () => () => {
      const now = pending.current;
      if (!now) return;
      clearTimeout(now.timer);
      void latest.current(now.value).catch(() => undefined);
    },
    [],
  );
  const hold = useCallback((value: T) => {
    if (pending.current) clearTimeout(pending.current.timer);
    setHeld({ value, sent: false });
    const timer = setTimeout(() => {
      pending.current = null;
      setHeld({ value, sent: true });
      latest.current(value).catch(() => setHeld(null));
    }, UNDO_MS);
    pending.current = { value, timer };
  }, []);
  const undo = useCallback(() => {
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = null;
    setHeld(null);
  }, []);
  return { held, hold, undo };
}
