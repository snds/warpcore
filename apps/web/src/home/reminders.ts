import { useCallback, useState } from "react";
import type { AutomationRun } from "@warpcore/contracts";
import { api } from "../chat/api";
import { usePolling } from "../tasks/tasks-state";

/** How often Home looks for reminders that went off: the scheduler sweeps every 30 s. */
const EVERY_MS = 30_000;

/**
 * TH.6: automation runs the person hasn't seen yet, newest first, for Home's "Needs you". `dismiss` marks one seen and
 * drops it at once; if that fails, it comes back on the next read.
 */
export function useReminders() {
  const [runs, setRuns] = useState<readonly AutomationRun[]>([]);

  const read = useCallback(() => {
    api.automationRuns(true).then(setRuns, () => {
      // A failed read keeps what's shown; the next one tries again.
    });
  }, []);
  usePolling(read, EVERY_MS);

  const dismiss = useCallback(
    (id: string) => {
      setRuns((all) => all.filter((r) => r.id !== id));
      api.seenAutomationRun(id).catch(read);
    },
    [read],
  );

  return { runs, dismiss };
}
