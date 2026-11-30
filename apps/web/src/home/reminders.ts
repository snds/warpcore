import { useCallback, useEffect, useRef, useState } from "react";
import type { AutomationRun } from "@warpcore/contracts";
import { api } from "../chat/api";
import { usePolling } from "../tasks/tasks-state";

/** How often Home looks for reminders that went off: the scheduler sweeps every 30 s. */
const EVERY_MS = 30_000;

/**
 * TH.6: automation runs the person hasn't seen yet, newest first, for Home's "Needs you". `dismiss` marks one seen and
 * drops it at once; if that fails, it comes back on the next read.
 */
// The last runs read, kept between visits to Home so they don't pop in after it draws (visual QA, 2026-11-29).
let lastRuns: readonly AutomationRun[] = [];

export function useReminders() {
  const [runs, setRuns] = useState<readonly AutomationRun[]>(lastRuns);
  useEffect(() => {
    lastRuns = runs;
  }, [runs]);
  // Runs the person cleared here. A read that left before the server marked one seen still lists it, so it's kept out
  // until a read no longer lists it at all.
  const cleared = useRef(new Set<string>());

  const read = useCallback(() => {
    api.automationRuns(true).then((fresh) => {
      const listed = new Set(fresh.map((r) => r.id));
      for (const id of cleared.current) if (!listed.has(id)) cleared.current.delete(id);
      setRuns(fresh.filter((r) => !cleared.current.has(r.id)));
    }, () => {
      // A failed read keeps what's shown; the next one tries again.
    });
  }, []);
  usePolling(read, EVERY_MS);

  const dismiss = useCallback(
    (id: string) => {
      cleared.current.add(id);
      setRuns((all) => all.filter((r) => r.id !== id));
      api.seenAutomationRun(id).catch(() => {
        cleared.current.delete(id);
        read();
      });
    },
    [read],
  );

  return { runs, dismiss };
}
