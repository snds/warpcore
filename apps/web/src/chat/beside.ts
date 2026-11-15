import type { Message, Session } from "@warpcore/contracts";
import { navigate, useRoute } from "../shell/navigation";
import { pushedScreens, routeFor, sessionPath, type Beside } from "./route";

/**
 * The pane beside the chat (Warpcore U-10), as an address: `/c/<id>?beside=page:<seq>.<n>`,
 * `canvas:<id>`, `note:<id>`, `diff:<task>` or `task:<task>`. The address is its one state, so a
 * reload or a rotation keeps it open, and changing chat closes it. This file is the light half; the
 * pane itself loads when one first opens.
 */

/** What stands beside this chat, if anything. */
export function useShownBeside(sessionId: string | null): Beside | null {
  const route = useRoute();
  return route.kind === "session" && route.id === sessionId ? route.beside : null;
}

/** `openBeside`'s id for a kind, as an address part. A page's is `<seq>.<n>`. */
export function besideFor(kind: Beside["kind"], id: string): Beside | null {
  if (kind === "page") {
    const at = /^(\d+)\.(\d+)$/.exec(id);
    return at && Number(at[2]) > 0 ? { kind, seq: Number(at[1]), n: Number(at[2]) } : null;
  }
  return { kind, id };
}

export const besideKey = (beside: Beside) => (beside.kind === "page" ? `page:${beside.seq}.${beside.n}` : `${beside.kind}:${beside.id}`);

/**
 * The seq a reply being written will be kept at: the one after the newest the chat has. A page in it
 * has that address while it's written, and keeps it once the reply is saved.
 */
export function writingSeq(session: Pick<Session, "lastSeq"> | null, messages: readonly Pick<Message, "seq">[]): number {
  let last = session?.lastSeq ?? 0;
  for (const message of messages) if (message.seq > last) last = message.seq;
  return last + 1;
}

/** Whether this app put the pane's address on the history itself, so closing can step back over it. */
let pushedHere = false;
/** What had focus when the pane opened: the card or the row. Focus goes back to it on close. */
let opener: { element: Element | null; key: string } | null = null;

/** Opens the pane on this chat. Opening another while one shows replaces it: only one thing at a time. */
export function openBesideAt(chat: string, beside: Beside) {
  const route = routeFor(window.location.pathname, window.location.search);
  const replacing = route.kind === "session" && route.beside !== null;
  if (!replacing) pushedHere = route.kind === "session" && route.id === chat;
  opener = { element: document.activeElement, key: besideKey(beside) };
  navigate(sessionPath(chat, beside), { replace: replacing });
}

/**
 * Whether the pane was opened from inside the app (a card, a row), so focus should move to it. Opened
 * by its address (a reload, a link from elsewhere), focus stays where the page starts.
 */
export const openedHere = (beside: Beside) => opener?.key === besideKey(beside);

/** The pane went away by other means (Back, another chat): nothing of its own is left to step over. */
export function forgetBeside() {
  pushedHere = false;
}

/**
 * Where focus can go back to when the thing that opened the pane has been drawn again: first where
 * it most likely was (the context panel, or a reply's card), then, once those have had time to come
 * back, anywhere else that opens the same thing.
 */
function openerAgain(key: string, late: boolean): HTMLElement | null {
  const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
  const PANEL = '[data-slot="context-panel"] ';
  const first =
    kind === "page"
      ? [`[data-opens="page:${id}"] a`, `${PANEL}[data-page="${id}"] button`]
      : kind === "canvas" || kind === "note"
        ? [`${PANEL}[data-doc="${id}"] a`]
        : kind === "diff"
          ? [`${PANEL}[data-diff="${id}"] a`, `${PANEL}[data-task="${id}"] button`, `${PANEL}[data-path] a[href$="/${id}/review"]`]
          : [`${PANEL}[data-task="${id}"] a`, `${PANEL}[data-task="${id}"] button`];
  const after = kind === "task" || kind === "diff" ? [`[data-task="${id}"] a`] : kind === "page" ? [`[data-page="${id}"] button`] : [`[data-doc="${id}"] a`];
  for (const selector of late ? [...first, ...after] : first) {
    const found = document.querySelector<HTMLElement>(selector);
    if (found) return found;
  }
  return null;
}

/**
 * Focus goes back to the card or row that opened the pane, once it's on screen again (the panel or
 * the conversation it was in may be drawn anew, and the conversation may take focus as it mounts);
 * else, where there's nothing to go back to, to the message box. A press elsewhere meanwhile wins.
 */
function returnFocus(key: string) {
  const was = opener?.key === key ? opener.element : null;
  opener = null;
  const started = Date.now();
  let pressed = false;
  const onPress = () => {
    pressed = true;
  };
  document.addEventListener("pointerdown", onPress, { once: true, capture: true });
  const look = () => {
    if (pressed) return;
    const late = Date.now() - started >= 1500;
    const target = was instanceof HTMLElement && was.isConnected ? was : openerAgain(key, late);
    if (target) {
      document.removeEventListener("pointerdown", onPress, { capture: true });
      return target.focus();
    }
    if (!late) return void setTimeout(look, 50);
    document.removeEventListener("pointerdown", onPress, { capture: true });
    const active = document.activeElement;
    if (!active || active === document.body || !active.isConnected) document.querySelector<HTMLElement>('[aria-label="Message"]')?.focus();
  };
  requestAnimationFrame(() => setTimeout(look, 0));
}

/** Closes the pane: back over its address when this app pushed it, else to the chat in place. */
export function closeBeside(chat: string, beside: Beside) {
  if (pushedHere && pushedScreens() > 0) {
    pushedHere = false;
    window.history.back();
  } else {
    pushedHere = false;
    navigate(sessionPath(chat), { replace: true });
  }
  returnFocus(besideKey(beside));
}
