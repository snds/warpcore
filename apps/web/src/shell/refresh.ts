import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DOCS_PATH, TASKS_PATH, type Route, type Section } from "../chat/route";
import { navigate } from "./navigation";

/**
 * Fetching a section again, and a second press on its tab. One way for every section, so each list
 * only says what "again" means for it.
 *
 * - `useSectionRefresh(fn)`: a section says how it fetches again. It gets back what its column
 *   passes as `onRefresh` (pull to refresh, on a phone) and what its "Check again" action runs
 *   (decisions §8: every pull has a plain action too). Both run `fn` and the shell's own reads.
 * - `useReselect(section, fn)`: what a second press on the section's tab does besides going to its
 *   root and fetching again. Without one, the screen scrolls back to its top. Chat registers one
 *   that goes to the newest message, since a chat's root is the end of it.
 * - The shell holds the provider, and runs a reselect with `useRunReselect()` (the tab bar's
 *   `onReselect`).
 */

type Run = () => unknown;

type Registry = {
  /** The shell's own reads: what needs you, what's running, today's spend. */
  shell: Run;
  /** The section on screen says how it fetches again. The newest wins, and the one before comes back when it goes. */
  sections: { run: Run }[];
  reselect: { section: Section; run: Run }[];
  /** Tells `useSectionRefresh`'s callers a refresh is under way. */
  listeners: Set<() => void>;
  busy: number;
};

const RefreshContext = createContext<Registry | null>(null);

/** Runs every read and settles when the slowest has. A read that fails is the section's to say. */
function runAll(registry: Registry): Promise<void> {
  const section = registry.sections.at(-1)?.run;
  const runs = [registry.shell, ...(section ? [section] : [])];
  registry.busy += 1;
  registry.listeners.forEach((l) => l());
  // Each starts now; one that throws counts as one that failed.
  const started = runs.map((run) => {
    try {
      return Promise.resolve(run());
    } catch (error) {
      return Promise.reject(error);
    }
  });
  return Promise.allSettled(started).then(() => {
    registry.busy -= 1;
    registry.listeners.forEach((l) => l());
  });
}

/** Under the shell. `shell` is the shell's own reads, run with every section's. */
export function RefreshProvider({ shell, children }: { shell: Run; children: ReactNode }) {
  const latest = useRef(shell);
  latest.current = shell;
  const [registry] = useState<Registry>(() => ({ shell: () => latest.current(), sections: [], reselect: [], listeners: new Set(), busy: 0 }));
  return createElement(RefreshContext.Provider, { value: registry }, children);
}

export type SectionRefresh = {
  /** For the section's column: `<AppFrameList onRefresh={refresh.onRefresh}>`. A phone pulls it. */
  onRefresh: () => Promise<void>;
  /** For the plain "Check again" action beside it: the same reads. */
  checkAgain: () => Promise<void>;
  /** A refresh is under way: the action keeps its label and shows it's working (Button `loading`). */
  checking: boolean;
};

/**
 * The section on screen says how to fetch itself again. Call it once, in the section's root. `fn`
 * may return a promise; the column stays busy and "Check again" stays loading until it settles.
 */
export function useSectionRefresh(fn: Run): SectionRefresh {
  const registry = useContext(RefreshContext);
  const latest = useRef(fn);
  latest.current = fn;
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!registry) return;
    const entry = { run: () => latest.current() };
    registry.sections.push(entry);
    const listen = () => setChecking(registry.busy > 0);
    registry.listeners.add(listen);
    return () => {
      registry.sections = registry.sections.filter((e) => e !== entry);
      registry.listeners.delete(listen);
    };
  }, [registry]);

  const run = useCallback(() => (registry ? runAll(registry) : Promise.allSettled([Promise.resolve(latest.current())]).then(() => undefined)), [registry]);
  return useMemo(() => ({ onRefresh: run, checkAgain: run, checking }), [checking, run]);
}

/**
 * What a second press on `section`'s tab does on this screen, instead of scrolling back to the top.
 * Going to the section's root and fetching again happen either way.
 */
export function useReselect(section: Section, fn: Run): void {
  const registry = useContext(RefreshContext);
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    if (!registry) return;
    const entry = { section, run: () => latest.current() };
    registry.reselect.push(entry);
    return () => {
      registry.reselect = registry.reselect.filter((e) => e !== entry);
    };
  }, [registry, section]);
}

/** A section's root: its list. Chat's is the chat that's open, so a chat stays where it is. */
export function rootOf(section: Section, route: Route): string | null {
  if (section === "chat") return route.kind === "chats" ? "/" : null;
  const root = section === "docs" ? DOCS_PATH : TASKS_PATH;
  return route.kind === section ? null : root;
}

/** Every scroller in the content that isn't at its top goes back there. */
export function scrollContentToTop(root: ParentNode = document) {
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  for (const el of root.querySelectorAll<HTMLElement>('[data-slot="app-frame-main"], [data-slot="app-frame-main"] *')) {
    if (el.scrollTop > 0 && el.scrollHeight > el.clientHeight) el.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }
}

/**
 * The shell's handler for a second press on the active tab (cross-app decisions §8): back to the
 * section's root (Home's own, for Home's tab), to its top (or what the screen registered instead), and every read again.
 */
export function useRunReselect(route: Route): (section: Section, home?: boolean) => void {
  const registry = useContext(RefreshContext);
  const latestRoute = useRef(route);
  latestRoute.current = route;
  return useCallback(
    // `home`: Home's tab, which holds the board (TH.4), so its root is the bare address.
    (section: Section, home = false) => {
      const root = home ? (latestRoute.current.kind === "home" ? null : "/") : rootOf(section, latestRoute.current);
      if (root) navigate(root);
      const own = registry?.reselect.filter((e) => e.section === section).at(-1);
      // Once the root has drawn, so its own scroller is the one that moves.
      requestAnimationFrame(() => (own ? own.run() : scrollContentToTop()));
      if (registry) void runAll(registry);
    },
    [registry],
  );
}
