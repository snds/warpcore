import { useEffect } from "react";

/**
 * Whether reloading the page now would lose someone's work. One answer for the whole app: the build
 * watch asks before it reloads by itself (./build-watch.ts), and whatever holds work that a reload
 * would drop says so here.
 *
 * A hold is a question asked at that moment, so nothing has to keep it up to date. It answers with a
 * few words on what's in the way, or nothing.
 */
type Hold = () => string | null | false | undefined;

const holds = new Set<Hold>();

/** Registers something a reload would lose. Returns how to take it back. */
export function holdReload(hold: Hold): () => void {
  holds.add(hold);
  return () => {
    holds.delete(hold);
  };
}

/** The same, for a component or a provider: held while `held` is true and it's on screen. */
export function useReloadHold(reason: string, held: boolean) {
  useEffect(() => {
    if (!held) return;
    return holdReload(() => reason);
  }, [reason, held]);
}

/** What the page itself shows: a field being typed in, a form that saves nowhere, an open dialog, an open editor. */
function pageHolds(): string[] {
  const found: string[] = [];
  const active = document.activeElement;
  const typing = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || (active instanceof HTMLElement && active.isContentEditable);
  if (typing) found.push("someone is typing");
  // Settings and Spend are pages of forms: a key or a cap half typed there is saved nowhere.
  if (/^\/(settings|spend)(\/|$)/.test(window.location.pathname)) found.push("a settings page is open");
  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) found.push("a dialog is open");
  // A live doc keeps its edits only in the page until they reach the server, and while the connection is
  // away it says "keep this open". So an editor on the page holds, focused or not.
  if (document.querySelector('[contenteditable]:not([contenteditable="false"])')) found.push("an editor is open");
  return found;
}

/** Everything in the way of a reload right now, in a few words each. Empty means none. */
export function reloadHolds(): string[] {
  const said: string[] = [];
  for (const hold of holds) {
    try {
      const reason = hold();
      if (reason) said.push(reason);
    } catch {
      // A hold that can't answer counts as held: not reloading is the safe mistake.
      said.push("something couldn't be checked");
    }
  }
  return [...said, ...pageHolds()];
}

/** True when a reload would lose nothing: no reply streaming, nothing being sent, no unsaved text, no dialog. */
export function canReloadNow(): boolean {
  return reloadHolds().length === 0;
}
