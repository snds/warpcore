import { useEffect, useMemo, useSyncExternalStore } from "react";
import { holdAsk } from "../chat/drafts";
import { NEW_PATH, besideFor, cameFrom, currentAddress, currentRoute, docPath, goTo, largePath, noteLastChat, onRouteChange, pushedScreens, redirectFor, routeFor, screenBehind, sessionPath, sectionOf, taskPath, taskReviewPath, type Beside, type Route, type Section } from "../chat/route";

/**
 * How the app moves between its places. The address is the one source of truth: every screen reads
 * it with `useRoute`, and everything that goes somewhere calls `navigate`. Nothing else keeps a
 * "current place".
 */

let signIn: "connected" | "failed" | null = null;

/**
 * How a provider's sign-in page said it went, for the models section to say once. It stands until
 * the person goes somewhere else. Reading it changes nothing, so a screen drawn twice reads the same.
 */
export const signInOutcome = () => signIn;

/**
 * Run once, before anything reads the address. An address from before the sections had their own
 * becomes today's, in place, so Back skips it. And the answer a provider's sign-in page sends back
 * (`/settings/models?signin=connected|failed`) is taken out of the address and kept, so a reload
 * doesn't repeat it.
 */
export function settleAddress() {
  // G9: another app's Ask lands as a new chat with the question in its box, in the project it names.
  if (window.location.pathname.replace(/\/$/, "") === "/ask") {
    holdAsk(window.location.search);
    window.history.replaceState(window.history.state, "", NEW_PATH);
    return;
  }
  const next = redirectFor(window.location.pathname, window.location.search);
  const url = new URL(next ?? `${window.location.pathname}${window.location.search}`, window.location.origin);
  const outcome = url.searchParams.get("signin");
  if (outcome !== null && routeFor(url.pathname).kind === "settings") {
    signIn = outcome === "connected" || outcome === "failed" ? outcome : null;
    url.searchParams.delete("signin");
  } else if (!next) return;
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${window.location.hash}`);
}

if (typeof window !== "undefined") {
  noteLastChat(currentRoute());
  onRouteChange(() => {
    signIn = null;
    noteLastChat(currentRoute());
  });
}


/**
 * Goes to an address. A pushed screen is one step for Back; `replace` is for an address that only
 * stands in for another (the bare address, an old one). Sheets, dialogs and menus never call this.
 * `from` names the place being left, for a Back arrow on the screen that opens.
 */
export function navigate(path: string, { replace = false, from }: { replace?: boolean; from?: string } = {}) {
  const url = new URL(path, window.location.origin);
  const settled = redirectFor(url.pathname, url.search);
  const to = settled ?? `${url.pathname}${url.search}`;
  if (to === currentAddress()) window.dispatchEvent(new Event(SAME_PLACE));
  goTo(to, replace ? "replace" : "push", from);
}

const SAME_PLACE = "warpcore:same-place";
/** Hears the open place asked for again, which changes no address. */
export function onSamePlace(listener: () => void): () => void {
  window.addEventListener(SAME_PLACE, listener);
  return () => window.removeEventListener(SAME_PLACE, listener);
}

/**
 * A back button's press: pops the pushed screen, exactly as the browser's own Back does. Arrived at
 * straight from a link, with none of this app's screens behind it, it goes to `fallback` instead
 * (the place the screen belongs to) rather than out of the app.
 */
export function goBack(fallback: string) {
  if (pushedScreens() > 0) window.history.back();
  else navigate(fallback, { replace: true });
}

/** This screen was opened from that one, just before it. */
export const openedFrom = (path: string) => screenBehind() === path;

/**
 * One level up, to a screen that's known: a thread's list, a file's thread. Back over this one when that's the screen
 * behind it, so the browser's own Back never brings it up again.
 */
export function stepOut(path: string) {
  if (openedFrom(path)) window.history.back();
  else navigate(path, { replace: true });
}

/** The place the address names. The same object until the address changes. */
export function useRoute(): Route {
  const address = useSyncExternalStore(onRouteChange, currentAddress, () => "/");
  return useMemo(() => {
    const url = new URL(address, "http://app");
    return routeFor(url.pathname, url.search);
  }, [address]);
}

/** The place this screen was opened from, when Back has a name to give ("Back to Home"). */
export const useCameFrom = (): string | null => useSyncExternalStore(onRouteChange, cameFrom, () => null);

/** Chat, Docs or Tasks; null on Search, Spend and Settings, where no tab is active. */
export function useSection(): Section | null {
  return sectionOf(useRoute());
}

export type BesideKind = Beside["kind"];
/** What a pane beside the chat is asked to show. `chat` is the chat it belongs to, when known. */
export type BesideRequest = { kind: BesideKind; id: string; chat: string | null };

let pane: ((request: BesideRequest) => boolean) | null = null;

/**
 * The chat workspace's pane takes over `openBeside` once it exists. It answers false for what it
 * can't show, and the fallback below runs. Returns how to take it away again.
 */
export function registerBesidePane(open: (request: BesideRequest) => boolean): () => void {
  pane = open;
  return () => {
    if (pane === open) pane = null;
  };
}

/**
 * Opens something beside the chat: a page a reply made, a canvas, a note, a task's diff, a task.
 * Until the chat workspace registers its pane, each opens at its own address instead: a task at
 * `/tasks/<id>`, a diff at `/tasks/<id>/review`, a canvas or note at `/docs/<id>`. A page stays
 * the block it is inside its reply, so there's nowhere to go and this answers false.
 * `thread`: the thread beside its project's chat that asked (`useKeptChat`).
 */
export function openBeside(kind: BesideKind, id: string, thread: string | null = null): boolean {
  const route = routeFor(window.location.pathname, window.location.search);
  const chat = route.kind === "session" ? route.id : null;
  // From a thread beside its project's chat: large, over both. Another one while it's open takes its place.
  const beside = thread ? besideFor(kind, id) : null;
  if (thread && beside) {
    const over = route.kind === "home" ? largePath(route, thread, beside) : null;
    if (over) {
      navigate(over, { replace: true });
      return true;
    }
    navigate(chat ? sessionPath(chat, beside, thread) : sessionPath(thread, beside), { replace: route.kind === "session" && route.thread === thread && route.beside !== null });
    return true;
  }
  if (pane?.({ kind, id, chat })) return true;
  if (kind === "page") return false;
  navigate(kind === "task" ? taskPath(id) : kind === "diff" ? taskReviewPath(id) : docPath(id));
  return true;
}

/** Whether a click is a plain one on a link to a place in this app, which shouldn't load a new page. */
function inAppLink(event: MouseEvent): HTMLAnchorElement | null {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!(link instanceof HTMLAnchorElement) || link.target || link.hasAttribute("download")) return null;
  if (link.origin !== window.location.origin || link.pathname.startsWith("/api/") || link.pathname.startsWith("/assets/")) return null;
  return link;
}

/**
 * The tabs and the spend status are real links, so they can be opened in a new tab, copied and
 * read as places. A plain click on one moves inside the app instead of loading the page again.
 * A link with `data-from` names the place it stands in, for the next screen's Back arrow. One with `data-instead`
 * takes the open place's own step on the history.
 */
export function useInAppLinks() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const link = inAppLink(event);
      if (!link) return;
      event.preventDefault();
      navigate(`${link.pathname}${link.search}`, { from: link.dataset.from, replace: link.dataset.instead !== undefined });
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
}
