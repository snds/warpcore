import { useEffect, useState } from "react";
import { type ChangeCombined, Combined, TaskResponse, type TaskView } from "@warpcore/contracts";
import { apiRequest } from "../chat/api";

/** Apart from the rest of the API: the app's first download never needs it. */
const Changed = TaskResponse.pick({ task: true });
export const combineApi = {
  read: (id: string) => apiRequest(Combined, `/tasks/${id}/combined`),
  change: (id: string, change: ChangeCombined) => apiRequest(Changed, `/tasks/${id}/combined`, change).then((r) => r.task),
  /** Puts approved changes back as they were. */
  undo: (id: string) => apiRequest(Changed, `/tasks/${id}/undo`, {}).then((r) => r.task),
};

/** The one skill this work makes, read again each time its changes do. Undefined until it's here; null when there's none to show. */
export function useCombined(task: TaskView): Combined | null | undefined {
  const [read, setRead] = useState<{ id: string; at: string; combined: Combined | null } | null>(null);
  const { id, updatedAt: at } = task;
  const wanted = task.combines !== undefined && !task.undone && (task.waiting?.kind === "proposal" || task.resolution === "applied");
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    combineApi.read(id).then(
      (combined) => current && setRead({ id, at, combined }),
      // What was shown stands when one look fails.
      () => current && setRead((was) => (was?.id === id ? was : { id, at, combined: null })),
    );
    return () => {
      current = false;
    };
  }, [at, id, wanted]);
  if (!wanted) return null;
  return read?.id === id ? read.combined : undefined;
}
