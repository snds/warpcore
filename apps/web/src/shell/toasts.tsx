import { isOnline, onConnection } from "../chat/connection";
import { useAppStatus } from "../chat/conversation-state";
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";

/**
 * Toasts (Warpcore U-04, cross-app decisions §1 channel 2; Unicron's `Toaster`, contract 5.1b #19 and
 * 5.1c C6): a finished action, said once, with one action at most. The frame puts them: bottom left
 * of the content on a desktop, three at most; the status strip's slot on a phone, one at a time.
 * 6 s with Undo and 4 s without (Unicron's times). The words name the thing and end with no full stop.
 *
 * - `useToast()` says something finished: `toast("Cancelled Nightly audit")`.
 * - `useUndoToast()` says something reversible happened, with Undo. What it did is already done, or
 *   waits (`done`) until the toast has had its time: the timer lives here, above every page, so Undo
 *   still works after the person leaves the section it happened in. After a keyboard removal focus
 *   goes to Undo (`takeFocus`), and back to `returnFocus` when the toast leaves.
 *
 * Unicron's toasts and their Toaster are one module, sonner's copy, which nothing needs before the
 * first toast. So it is fetched once the app is idle, and the Toaster is put in the frame then.
 */

const loadToasts = () => import("@unicron/ui/sonner");

/**
 * The Toaster, fetched. A fetch that fails (offline, a build gone from the server) draws nothing
 * rather than taking the app down with it, and says so, so the next toast can ask again.
 */
const Nothing = () => null;
const fetchToaster = (failed: () => void) =>
  lazy<ComponentType>(() =>
    loadToasts().then(
      (m) => ({ default: m.Toaster as ComponentType }),
      () => {
        failed();
        return { default: Nothing };
      },
    ),
  );

type ToastOptions = {
  /** One sentence under the title. */
  description?: string;
  /** The one action. Pressing it also takes the toast away. */
  action?: { label: string; onClick: () => void };
  takeFocus?: boolean;
  returnFocus?: HTMLElement | null | (() => HTMLElement | null | undefined);
  /** The toast left without its action being pressed: its time ran out, or it was swiped away. */
  onGone?: () => void;
};

type Raise = (title: string, options?: ToastOptions) => void;

/** How long a toast's Undo is offered. Unicron's time for a toast with an action. */
export const UNDO_MS = 6_000;

/** Raised before the Toaster was there (a slow connection): shown once it is. */
type Waiting = { title: string; options: ToastOptions };

const ToastContext = createContext<Raise | null>(null);
/** How many toasts are up or waiting their turn. */
const PendingContext = createContext(0);

/** In the frame: the Toaster once it's wanted, and every toast's way there. */
export function ToastsProvider({ children }: { children: ReactNode }) {
  const [wanted, setWanted] = useState(false);
  const [mounted, setMounted] = useState(false);
  // Read when a toast is raised, which may be by a caller holding an older `raise`.
  const ready = useRef(false);
  ready.current = mounted;
  const waiting = useRef<Waiting[]>([]);
  const [pending, setPending] = useState(0);
  // Each try at fetching the Toaster; a failed one is tried again when the next toast is raised.
  const [attempt, setAttempt] = useState(0);
  const missed = useRef(false);
  const Toaster = useMemo(
    () =>
      fetchToaster(() => {
        missed.current = true;
      }),
    // A new try each time `attempt` moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attempt],
  );

  const show = useCallback((title: string, options: ToastOptions) => {
    void loadToasts().then(
      ({ toast }) => {
        let left = false;
        const leave = () => {
          if (left) return false;
          left = true;
          setPending((n) => Math.max(0, n - 1));
          return true;
        };
        const action = options.action && {
          label: options.action.label,
          onClick: () => {
            if (leave()) options.action?.onClick();
          },
        };
        const gone = () => {
          if (leave()) options.onGone?.();
        };
        toast(title, {
          description: options.description,
          action,
          takeFocus: options.takeFocus,
          returnFocus: options.returnFocus,
          onAutoClose: gone,
          onDismiss: gone,
        });
      },
      // No way to show it: what waits on its time still happens, after that time, and the next toast tries again.
      () => {
        missed.current = true;
        setTimeout(() => {
          setPending((n) => Math.max(0, n - 1));
          options.onGone?.();
        }, UNDO_MS);
      },
    );
  }, []);

  // Fetched once the app has started and is idle, so the first toast is there at once without slowing the
  // start on a slow link. Not while offline: a file that can't be fetched reads as one gone with an old build
  // (./build-watch.ts), so it waits for the connection.
  const { status } = useAppStatus();
  const started = status === "ready";
  useEffect(() => {
    if (!started) return;
    let stop = () => {};
    const fetch = () => {
      if (isOnline()) {
        setWanted(true);
        return;
      }
      stop = onConnection((online) => {
        if (!online) return;
        stop();
        setWanted(true);
      });
    };
    if (typeof window.requestIdleCallback !== "function") {
      const timer = setTimeout(fetch, 2_000);
      return () => {
        clearTimeout(timer);
        stop();
      };
    }
    const idle = window.requestIdleCallback(fetch, { timeout: 5_000 });
    return () => {
      window.cancelIdleCallback(idle);
      stop();
    };
  }, [started]);

  // The Toaster is listening: what was raised before it was there shows now, in order.
  useEffect(() => {
    if (!mounted) return;
    for (const { title, options } of waiting.current.splice(0)) show(title, options);
  }, [mounted, show]);

  const raise = useCallback<Raise>(
    (title, options = {}) => {
      setPending((n) => n + 1);
      if (missed.current) {
        // The last fetch failed: try again.
        missed.current = false;
        ready.current = false;
        setMounted(false);
        setAttempt((n) => n + 1);
      }
      if (ready.current) {
        show(title, options);
        return;
      }
      setWanted(true);
      waiting.current.push({ title, options });
    },
    [show],
  );

  return (
    <ToastContext.Provider value={raise}>
      <PendingContext.Provider value={pending}>{children}</PendingContext.Provider>
      {wanted && (
        <Suspense fallback={null}>
          <Toaster />
          <Mounted onMount={() => setMounted(true)} />
        </Suspense>
      )}
    </ToastContext.Provider>
  );
}

/** Says when the Toaster beside it has drawn: its effects (subscribing to toasts) run before this one's. */
function Mounted({ onMount }: { onMount: () => void }) {
  const latest = useRef(onMount);
  latest.current = onMount;
  useEffect(() => latest.current(), []);
  return null;
}

/**
 * A toast is up, or waiting its turn. On a phone a status strip with an action holds toasts back
 * until it ends (Unicron C6, made for undo send), so the shell's strips, whose action only repeats a
 * press on the strip, set their action aside meanwhile and let the toast through.
 */
export function useToastsPending(): boolean {
  return useContext(PendingContext) > 0;
}

/** Say that something finished: one line that names the thing, no full stop, at most one action. 4 s, or 6 s with an action. */
export function useToast(): Raise {
  return useContext(ToastContext) ?? raiseAlone;
}

/** Outside the shell (a part drawn on its own, as in a unit test): straight to Unicron's toasts, wherever a Toaster listens. */
const raiseAlone: Raise = (title, options = {}) => {
  void loadToasts().then(
    ({ toast }) => {
      let left = false;
      const leave = () => !left && (left = true);
      toast(title, {
        description: options.description,
        action: options.action && { label: options.action.label, onClick: () => leave() && options.action?.onClick() },
        takeFocus: options.takeFocus,
        returnFocus: options.returnFocus,
        onAutoClose: () => leave() && options.onGone?.(),
        onDismiss: () => leave() && options.onGone?.(),
      });
    },
    () => undefined,
  );
};

export type UndoToast = {
  /** What happened, naming the thing: "Archived Budget for audits". */
  what: string;
  /** Puts it back. */
  undo: () => void;
  /** Undo's time has passed (or the toast was swiped away) without it: what waits for that, happens now. */
  done?: () => void;
  /** A keyboard action removed the focused control: focus goes to Undo, and back when the toast leaves. */
  takeFocus?: boolean;
  /** Where focus goes back to. By default, wherever it was before, if that's still on the page. */
  returnFocus?: HTMLElement | null | (() => HTMLElement | null | undefined);
};

/** Something reversible happened: say so with Undo, for 6 s. `done` runs once Undo has had its time. */
export function useUndoToast(): (undo: UndoToast) => void {
  const raise = useToast();
  return useMemo(
    () =>
      ({ what, undo, done, takeFocus, returnFocus }: UndoToast) =>
        raise(what, { action: { label: "Undo", onClick: undo }, takeFocus, returnFocus, onGone: done }),
    [raise],
  );
}
