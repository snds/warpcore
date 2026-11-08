/**
 * Where a conversation lives in the address bar, so a reload, a link or the back button lands in the
 * same place.
 */
export type Route = { kind: "home" } | { kind: "new" } | { kind: "library" } | { kind: "tasks" } | { kind: "session"; id: string };

const SESSION_PATH = /^\/c\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;

export function routeFor(pathname: string): Route {
  const session = SESSION_PATH.exec(pathname);
  if (session) return { kind: "session", id: session[1]!.toLowerCase() };
  if (pathname === "/new" || pathname === "/new/") return { kind: "new" };
  if (pathname === "/library" || pathname === "/library/") return { kind: "library" };
  if (pathname === "/tasks" || pathname === "/tasks/") return { kind: "tasks" };
  return { kind: "home" };
}

export const NEW_PATH = "/new";
export const LIBRARY_PATH = "/library";
export const TASKS_PATH = "/tasks";
export const sessionPath = (id: string) => `/c/${id}`;

/** Only when it would change, so opening what's already open doesn't add a step to go back through. */
export function goTo(path: string, how: "push" | "replace") {
  if (window.location.pathname === path) return;
  if (how === "push") window.history.pushState(null, "", path);
  else window.history.replaceState(null, "", path);
}
