import { useSyncExternalStore } from "react";
import { canReloadNow } from "./can-reload";

/**
 * How an open page learns the server has a newer front end, and when it reloads for it.
 *
 * The build names itself twice (vite.config.ts): a meta tag in the page, and `build.json` beside it.
 * The page reads `build.json` now and then. Another name there means a new version is ready. It then
 * shows one quiet sign, and reloads by itself only in a quiet moment: nobody is looking or nobody has
 * touched it for a while, nothing would be lost (./can-reload.ts), and it hasn't tried already.
 */

/** How often to look while the page is in view. */
export const CHECK_MS = 15 * 60 * 1000;
/** Out of view this long is a quiet moment. */
export const HIDDEN_MS = 60 * 1000;
/** No key, click, touch or scroll for this long is one too. */
export const IDLE_MS = 5 * 60 * 1000;
/** How often to ask whether the quiet moment has come, while a new version waits. */
const TICK_MS = 30 * 1000;
/** What counts as someone using the page. The wheel too: reading down a long reply is use, with no key or click. */
const INPUTS = ["keydown", "pointerdown", "touchstart", "wheel"];

const AUTO_KEY = "warpcore.autoUpdate";
const RELOADED_FOR_KEY = "warpcore.reloadedFor";

export type BuildWatch = {
  /** This page's build. Null on a dev server, which has none: nothing is watched there. */
  running: string | null;
  /** The newer build the server has, once one is seen. */
  offered: string | null;
  /** A file this page needs is gone with the old build: nothing more loads until a reload. Say "Reload to continue". */
  blocked: boolean;
};

/**
 * The build a `build.json` names. Null means "can't tell", never "new": a sign-in page, an error page
 * and a proxy's page all come back in its place.
 */
export function readBuild(text: string): string | null {
  try {
    const value = JSON.parse(text) as unknown;
    const build = typeof value === "object" && value !== null ? (value as { build?: unknown }).build : null;
    return typeof build === "string" && /^[\w.-]{1,64}$/.test(build) ? build : null;
  } catch {
    return null;
  }
}

/** Updating by itself is on unless turned off. */
export function readAutoUpdate(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveAutoUpdate(on: boolean) {
  try {
    localStorage.setItem(AUTO_KEY, on ? "on" : "off");
  } catch {
    // Not remembered. It goes back to the default next time.
  }
}

/** What the watch needs from the world, so a test can stand in for it. */
export type WatchEnv = {
  running: string | null;
  /** The build the server names now, or null when it can't be told. */
  fetchBuild: () => Promise<string | null>;
  now: () => number;
  canReload: () => boolean;
  auto: () => boolean;
  reload: () => void;
  /** Whether this tab already reloaded for that build. Marks it when not. False with no storage: no way to tell a loop. */
  firstReloadFor: (build: string) => boolean;
};

export function createBuildWatch(env: WatchEnv) {
  let state: BuildWatch = { running: env.running, offered: null, blocked: false };
  const listeners = new Set<() => void>();
  let started = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let checkedAt = 0;
  let looking: Promise<void> | null = null;
  let hiddenSince: number | null = null;
  /** How long the page was out of view, until someone touches it again. */
  let awayFor = 0;
  let lastInput = env.now();

  const set = (next: Partial<BuildWatch>) => {
    const merged = { ...state, ...next };
    if (merged.offered === state.offered && merged.blocked === state.blocked) return;
    state = merged;
    for (const listener of listeners) listener();
  };

  const quiet = () => {
    const now = env.now();
    if (hiddenSince !== null) return now - hiddenSince >= HIDDEN_MS;
    return awayFor >= HIDDEN_MS || now - lastInput >= IDLE_MS;
  };

  /**
   * Reloads if this is the moment. A page that can't load its next file has nothing left to disturb,
   * so it doesn't wait for a quiet moment: only for nothing to be lost.
   */
  const reloadIfQuiet = () => {
    const offered = state.offered;
    if (!offered || !env.auto()) return;
    if (!state.blocked && !quiet()) return;
    if (!env.canReload()) return;
    // Once per build: if a reload doesn't land on it, the sign takes over rather than a loop.
    if (!env.firstReloadFor(offered)) return;
    env.reload();
  };

  const check = (): Promise<void> => {
    if (!state.running) return Promise.resolve();
    looking ??= (async () => {
      checkedAt = env.now();
      try {
        const build = await env.fetchBuild();
        if (build === null) return;
        set({ offered: build === state.running ? null : build, blocked: build === state.running ? false : state.blocked });
      } catch {
        // Offline, or signed out. Look again later.
      } finally {
        looking = null;
      }
      reloadIfQuiet();
    })();
    return looking;
  };

  const visible = () => document.visibilityState === "visible";

  const onVisibility = () => {
    if (!visible()) {
      hiddenSince = env.now();
      return;
    }
    if (hiddenSince !== null) awayFor = env.now() - hiddenSince;
    hiddenSince = null;
    void check();
  };
  const onShown = (event: PageTransitionEvent) => {
    // Back from the browser's page cache, which fires no load.
    if (event.persisted) void check();
  };
  const onOnline = () => void check();
  const onInput = () => {
    lastInput = env.now();
    awayFor = 0;
  };
  const onTick = () => {
    if (visible() && env.now() - checkedAt >= CHECK_MS) void check();
    else reloadIfQuiet();
  };

  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Begins watching. Does nothing on a dev server, or a second time. */
    start() {
      if (started || !state.running) return;
      started = true;
      if (!visible()) hiddenSince = env.now();
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("pageshow", onShown);
      window.addEventListener("online", onOnline);
      for (const kind of INPUTS) window.addEventListener(kind, onInput, { capture: true, passive: true });
      timer = setInterval(onTick, TICK_MS);
      void check();
    },
    stop() {
      if (!started) return;
      started = false;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onShown);
      window.removeEventListener("online", onOnline);
      for (const kind of INPUTS) window.removeEventListener(kind, onInput, { capture: true });
      if (timer) clearInterval(timer);
      timer = null;
    },
    /** Looks now. For right after a server update or restart finishes. */
    checkNow: check,
    /**
     * A lazy file failed to load. If that's because a new build replaced it, the page reloads when
     * nothing would be lost, and otherwise says "Reload to continue". Resolves true when a new build
     * explains it, false when it's some other failure, which is left to whoever asked for the file.
     */
    async lazyFileFailed(): Promise<boolean> {
      await check();
      if (!state.offered) return false;
      set({ blocked: true });
      reloadIfQuiet();
      return true;
    },
    /** The person pressed Reload. At once, whatever the moment. */
    reload: () => env.reload(),
  };
}

function runningBuild(): string | null {
  if (typeof document === "undefined") return null;
  return document.querySelector<HTMLMetaElement>('meta[name="warpcore-build"]')?.content || null;
}

async function fetchBuild(): Promise<string | null> {
  const response = await fetch("/build.json", { cache: "no-store", redirect: "manual" });
  if (!response.ok) return null;
  return readBuild(await response.text());
}

function firstReloadFor(build: string): boolean {
  try {
    if (sessionStorage.getItem(RELOADED_FOR_KEY) === build) return false;
    sessionStorage.setItem(RELOADED_FOR_KEY, build);
    return true;
  } catch {
    return false;
  }
}

/** The page's one watch. Started from main.tsx. */
export const buildWatch = createBuildWatch({
  running: runningBuild(),
  fetchBuild,
  now: () => Date.now(),
  canReload: canReloadNow,
  auto: readAutoUpdate,
  reload: () => window.location.reload(),
  firstReloadFor,
});

/** The watch's state, for whatever shows the sign. */
export function useBuildWatch(): BuildWatch {
  return useSyncExternalStore(buildWatch.subscribe, buildWatch.get, buildWatch.get);
}
