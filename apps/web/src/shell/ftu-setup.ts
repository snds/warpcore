import { useCallback, useEffect, useRef, useState } from "react";

/**
 * First-time-use setup (Sean, 2026-11-30): a short list of steps that tick themselves from real app
 * state, never by hand, so a step can't say "done" while the thing it stands for isn't. Each step names
 * how to check it and which app events can change the answer; the list checks again on those events,
 * when the window gets focus back, and when the page becomes visible (a change made on another device
 * or tab). Hide is the only manual control, and the list goes for good once every step is done.
 *
 * Kept free of Warpcore's own modules so it can move into Unicron for every app.
 */
export type FtuStep = {
  id: string;
  /** Whether it's done, read from the app. A failed read leaves the step as it was (not done, the first time). */
  check: () => boolean | Promise<boolean>;
  /** Window events after which the answer may have changed. */
  listens?: readonly string[];
};

export const CONNECTORS_CHANGED = "warpcore:connectors-changed";

/** A connector was signed in or out here: everything that shows its state reads it again. */
export function connectorsChanged() {
  window.dispatchEvent(new Event(CONNECTORS_CHANGED));
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

function saveFlag(key: string, value: "hidden" | "done") {
  try {
    localStorage.setItem(key, value);
  } catch {
    // A private window can refuse storage: the list shows again next time.
  }
}

/** One read shared by every step that asks within the same pass, such as two steps that both look at the projects. */
export function sharedRead<T>(read: () => Promise<T>, keepMs = 500): (() => Promise<T>) & { forget: () => void } {
  let last: { at: number; answer: Promise<T> } | null = null;
  const shared = () => {
    const now = Date.now();
    if (!last || now - last.at > keepMs) last = { at: now, answer: read() };
    return last.answer;
  };
  return Object.assign(shared, { forget: () => void (last = null) });
}

export type FtuState = {
  /** Each step's answer; a step missing here hasn't been read yet. */
  done: Record<string, boolean>;
  /** Every step has been read at least once. */
  ready: boolean;
  /** Hidden by the person, or finished. */
  hidden: boolean;
  hide: () => void;
};

/**
 * `steps` can be a new array each render: they are read through a ref, and only the set of ids and
 * events decides when to listen again. `remembered` seeds answers read earlier, so the list draws at
 * once when its screen comes back.
 */
export function useFtuSetup(storageKey: string, steps: readonly FtuStep[], remembered: Record<string, boolean> = {}): FtuState {
  const [hidden, setHidden] = useState(() => readFlag(storageKey));
  const [done, setDone] = useState<Record<string, boolean>>(remembered);
  const current = useRef(steps);
  current.current = steps;

  const ids = steps.map((s) => s.id).join("|");
  const events = [...new Set(steps.flatMap((s) => s.listens ?? []))].sort().join("|");

  const checkOne = useCallback((step: FtuStep, alive: () => boolean) => {
    Promise.resolve()
      .then(() => step.check())
      .then(
        (answer) => {
          if (alive()) setDone((was) => (was[step.id] === answer ? was : { ...was, [step.id]: answer }));
        },
        // A failed read keeps the last answer; on the first read it counts as not done yet.
        () => {
          if (alive()) setDone((was) => (step.id in was ? was : { ...was, [step.id]: false }));
        },
      );
  }, []);

  useEffect(() => {
    if (hidden) return;
    let live = true;
    const alive = () => live;
    const all = () => current.current.forEach((s) => checkOne(s, alive));
    const forEvent = (name: string) => () => current.current.filter((s) => s.listens?.includes(name)).forEach((s) => checkOne(s, alive));
    all();
    const handlers = events ? events.split("|").map((name) => [name, forEvent(name)] as const) : [];
    for (const [name, fn] of handlers) window.addEventListener(name, fn);
    const visible = () => {
      if (document.visibilityState === "visible") all();
    };
    window.addEventListener("focus", all);
    document.addEventListener("visibilitychange", visible);
    return () => {
      live = false;
      for (const [name, fn] of handlers) window.removeEventListener(name, fn);
      window.removeEventListener("focus", all);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [hidden, ids, events, checkOne]);

  const ready = steps.every((s) => s.id in done);
  const finished = ready && steps.length > 0 && steps.every((s) => done[s.id]);

  // Finished is for good: undoing a step later (a repo removed) doesn't bring the list back.
  useEffect(() => {
    if (finished && !hidden) {
      saveFlag(storageKey, "done");
      setHidden(true);
    }
  }, [finished, hidden, storageKey]);

  const hide = useCallback(() => {
    saveFlag(storageKey, "hidden");
    setHidden(true);
  }, [storageKey]);

  return { done, ready, hidden: hidden || finished, hide };
}
