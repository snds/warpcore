import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Banner, Button } from "@unicron/ui";
import { MonitorAttention } from "@warpcore/contracts";
import { count, meta } from "../shell/format";
import { MonitorReview } from "./monitor-review";
import { usePolling } from "../tasks/tasks-state";

/** Often enough that a pause shows on every open device within a minute. */
const LOOK_MS = 30_000;

async function loadAttention(): Promise<MonitorAttention | null> {
  const response = await fetch("/api/monitor/attention");
  // No monitor on this server, or signed out: no banner.
  if (!response.ok) return null;
  return MonitorAttention.parse(await response.json());
}

export { openTriage } from "./monitor-review";

/** What the banner is about, so "Not now" lasts until something new turns up. */
const keyOf = (seen: MonitorAttention) => [...seen.paused.map((p) => `${p.taskId}:${p.issueId}`), ...seen.flagged.map((f) => f.issueId)].sort().join();

type Monitor = {
  /** The banner has something to say, and the person hasn't put this lot away. */
  show: boolean;
  seen: MonitorAttention | null;
  dismiss: () => void;
  review: () => void;
};

const MonitorContext = createContext<Monitor | null>(null);

/**
 * w6-03: the plan's "a banner appears in every open surface session" when the monitor pauses or flags
 * something. It looks every 30 s and holds what it saw above every section, so going from one place
 * to another never brings back a banner the person put away, and the review behind it opens anywhere.
 * Not now lasts until something new turns up.
 */
export function MonitorProvider({ children }: { children: ReactNode }) {
  const [seen, setSeen] = useState<MonitorAttention | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const look = useCallback(() => {
    // Quiet when it fails: offline is normal, and the next look will do.
    loadAttention().then(setSeen, () => undefined);
  }, []);
  usePolling(look, LOOK_MS);

  const key = seen ? keyOf(seen) : "";
  const some = seen !== null && seen.paused.length + seen.flagged.length > 0;
  // The banner pushes the page down, so it's only for a pause or something urgent (Sean, 2026-11-25). A flag for the
  // next review, like a fallback model, waits in the Monitor entry and its review.
  const pressing = seen !== null && (seen.paused.length > 0 || seen.flagged.some((f) => f.severity === "urgent"));
  const value = useMemo<Monitor>(
    () => ({ show: pressing && dismissed !== key, seen, dismiss: () => setDismissed(key), review: () => setOpen(true) }),
    [dismissed, key, seen, pressing],
  );
  return (
    <MonitorContext.Provider value={value}>
      {children}
      {/* Opened only while something is held; once open it stays, and says "Nothing held." if that all clears. */}
      {seen && (some || open) && <MonitorReview seen={seen} open={open} onOpenChange={setOpen} />}
    </MonitorContext.Provider>
  );
}

/** Whether the monitor's banner has something to say now (the shell shows one banner at a time). */
export function useMonitorShowing(): boolean {
  return useContext(MonitorContext)?.show ?? false;
}

/**
 * The Tasks page head's way into the monitor (Warpcore U-05's entry): how many things it paused or
 * flagged, and what opens its list. Null while there's nothing, so the entry shows only then, and
 * still shows after the banner was put away.
 */
export function useMonitorEntry(): { count: number; review: () => void } | null {
  const monitor = useContext(MonitorContext);
  const seen = monitor?.seen;
  const n = seen ? seen.paused.length + seen.flagged.length : 0;
  return monitor && n > 0 ? { count: n, review: monitor.review } : null;
}

/**
 * The monitor's banner (Warpcore U-04, channel 5): a shield, "Monitor", and counts, not sentences;
 * the detail is one press away (Review), and the rest is in logs. Warning when anything is paused or
 * urgent, info otherwise. Compact on a short screen. Under a `MonitorProvider`.
 */
export function MonitorNotice({ compact = false }: { compact?: boolean }) {
  const monitor = useContext(MonitorContext);
  if (!monitor?.show || !monitor.seen) return null;
  const { seen } = monitor;
  const paused = seen.paused.length;
  const urgent = seen.flagged.filter((f) => f.severity === "urgent").length;
  const flagged = seen.flagged.length;
  return (
    <Banner
      data-monitor-banner=""
      tone={paused + urgent > 0 ? "warning" : "info"}
      size={compact ? "compact" : "default"}
      icon="security"
      title="Monitor"
      body={meta(paused > 0 && `${count(paused)} paused`, flagged > 0 && `${count(flagged)} flagged`)}
      action={
        <Button variant="secondary" size="sm" onClick={monitor.review}>
          Review
        </Button>
      }
      onDismiss={monitor.dismiss}
      dismissLabel="Not now"
    />
  );
}
