import type { OwnExpert } from "@warpcore/contracts/project-asks";
import { useEffect, useSyncExternalStore } from "react";
import { apiRequest } from "./api";

/** Checked by the page that changes them. Here only what's shown is read, so the first screen doesn't carry the check. */
const Listed = { parse: (it: unknown) => (it as { experts?: OwnExpert[] } | null)?.experts ?? NONE };

/** The experts the person added, asked for once by whatever first names one. The same list everywhere, changed in Settings. */
let list: readonly OwnExpert[] | null = null;
let asked: Promise<void> | null = null;
const watching = new Set<() => void>();
const NONE: readonly OwnExpert[] = [];

export function putOwnExperts(next: readonly OwnExpert[] | null) {
  list = next;
  if (!next) asked = null;
  for (const tell of watching) tell();
}
/** Asks once. One that fails is asked for the next time something needs it. `again`: there's one this list may not have yet. */
export function loadOwnExperts(again = false): Promise<void> {
  if (again) asked = null;
  asked ??= apiRequest(Listed, "/experts")
    .then(putOwnExperts)
    .catch((err: unknown) => {
      asked = null;
      throw err;
    });
  return asked;
}
const watch = (tell: () => void) => {
  watching.add(tell);
  return () => void watching.delete(tell);
};

/** Removed ones too, for chats they're still in charge of. `when` false: nothing here needs them. */
export function useOwnExperts(when = true): readonly OwnExpert[] {
  const now = useSyncExternalStore(watch, () => list ?? NONE);
  useEffect(() => {
    if (when) void loadOwnExperts().catch(() => undefined);
  }, [when]);
  return now;
}
