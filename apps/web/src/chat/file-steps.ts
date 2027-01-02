import type { MadeItem } from "@warpcore/contracts";
import { besideOf, keyOf, useThreadMade } from "../projects/made-here";
import { navigate, useRoute } from "../shell/navigation";
import { sessionPath, type Beside } from "./route";

/** Where a file comes among what its thread made, and the steps to the ones on each side. None when it's the only one. */
export function useFileSteps(thread: string, beside: Beside): { known: MadeItem | null; count: number; place: string; before: (() => void) | null; after: (() => void) | null } {
  const files = useThreadMade();
  const route = useRoute();
  const key = beside.kind === "page" ? `${thread}:${beside.seq}.${beside.n}` : beside.id;
  const at = files.findIndex((it) => keyOf(it) === key);
  // However many are looked at, the way back is one step.
  const to = (n: number) => {
    const file = files[n];
    if (at < 0 || !file || route.kind !== "session") return null;
    return () => navigate(sessionPath(route.id, besideOf(file), route.thread), { replace: true });
  };
  return { known: files[at] ?? null, count: at < 0 ? 0 : files.length, place: `${at + 1} of ${files.length}`, before: to(at - 1), after: to(at + 1) };
}
