import { useCallback, useState } from "react";
import { isTaskActive, type TaskRunState, type TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { usePolling } from "../tasks/tasks-state";

/** How often the strip asks what's running. Its clock ticks on the device in between. */
const RUNNING_MS = 15_000;

/** The states a task runs in (`isTaskActive`), each asked for by name, so the answer is only those. */
const RUNNING_STATES = ["working", "thinking", "queued"] as const satisfies readonly TaskRunState[];

/**
 * Tasks running now, for the phone's status strip: every task the server says is queued, thinking
 * or working, and not on its way to stopping. Asked for only while the phone chrome shows.
 */
export function useRunningTasks(enabled: boolean) {
  const [running, setRunning] = useState<{ tasks: TaskView[]; at: number } | null>(null);
  const load = useCallback(
    () =>
      Promise.all(RUNNING_STATES.map((state) => api.tasks({ state }))).then(
        (answers) => setRunning({ tasks: answers.flatMap((r) => r.tasks).filter((t) => isTaskActive(t.state) && !t.stopping), at: Date.now() }),
        // Quiet when it fails: the strip just doesn't show, and the next look will do.
        () => undefined,
      ),
    [],
  );
  usePolling(load, enabled ? RUNNING_MS : null);
  return { running: enabled ? running : null, reload: load };
}
