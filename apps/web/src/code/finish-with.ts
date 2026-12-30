import type { FinishHow } from "@warpcore/contracts/this-computer";

/** How code mode's one button finishes work in the person's own folder, on this device. */
export const FINISH: Record<FinishHow, string> = { pull_request: "Open pull request", commit: "Commit", commit_push: "Commit and push" };
export const WAYS = Object.keys(FINISH) as FinishHow[];
const KEY = "warpcore.code.finish";

/** Null: they haven't been asked, so the first press asks. */
export function readFinishWith(): FinishHow | null {
  try {
    const kept = localStorage.getItem(KEY);
    return WAYS.find((it) => it === kept) ?? null;
  } catch {
    return null;
  }
}

export function saveFinishWith(how: FinishHow) {
  try {
    localStorage.setItem(KEY, how);
  } catch {
    // Not saved: it asks again next time.
  }
}
