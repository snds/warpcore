import { createContext, lazy, Suspense, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { MonitorAttention } from "@warpcore/contracts";
import { loadAgain } from "../shell/load-again";
import { usePolling } from "../tasks/tasks-state";

/** Only while something is held, so it loads apart from every page's start. */
const MonitorReview = lazy(() => loadAgain(() => import("./monitor-review")).then((m) => ({ default: m.MonitorReview })));

/** Often enough that a pause shows on every open device within a minute. */
const LOOK_MS = 30_000;

async function loadAttention(): Promise<MonitorAttention | null> {
  const response = await fetch("/api/monitor/attention");
  // No monitor on this server, or signed out: nothing to show.
  if (!response.ok) return null;
  return MonitorAttention.parse(await response.json());
}

type Monitor = { seen: MonitorAttention | null; review: () => void };

const MonitorContext = createContext<Monitor | null>(null);

/**
 * What the monitor paused or flagged, looked at every 30 s and held above every section, with its review, which opens
 * anywhere. Something urgent is a notification (../notifications), and what it paused waits in Home's Needs you: no
 * banner says either (Sean, 2026-12-22).
 */
export function MonitorProvider({ children }: { children: ReactNode }) {
  const [seen, setSeen] = useState<MonitorAttention | null>(null);
  const [open, setOpen] = useState(false);
  const look = useCallback(() => {
    // Quiet when it fails: offline is normal, and the next look will do.
    loadAttention().then(setSeen, () => undefined);
  }, []);
  usePolling(look, LOOK_MS);

  const some = seen !== null && seen.paused.length + seen.flagged.length > 0;
  const value = useMemo<Monitor>(() => ({ seen, review: () => setOpen(true) }), [seen]);
  return (
    <MonitorContext.Provider value={value}>
      {children}
      {/* Opened only while something is held; once open it stays, and says "Nothing held." if that all clears. */}
      {seen && (some || open) && (
        <Suspense fallback={null}>
          <MonitorReview seen={seen} open={open} onOpenChange={setOpen} />
        </Suspense>
      )}
    </MonitorContext.Provider>
  );
}

/** Opens the monitor's review, from a notification. Null outside the shell. */
export function useMonitorReview(): (() => void) | null {
  return useContext(MonitorContext)?.review ?? null;
}

/**
 * The Tasks page head's way into the monitor (Warpcore U-05's entry): how many things it paused or
 * flagged, and what opens its list. Null while there's nothing, so the entry shows only then.
 */
export function useMonitorEntry(): { count: number; review: () => void } | null {
  const monitor = useContext(MonitorContext);
  const seen = monitor?.seen;
  const n = seen ? seen.paused.length + seen.flagged.length : 0;
  return monitor && n > 0 ? { count: n, review: monitor.review } : null;
}
