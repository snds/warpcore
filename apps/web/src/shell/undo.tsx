import { lazy, Suspense, useEffect, type ComponentProps } from "react";
import type { Toaster as ToasterType } from "@unicron/ui";

/*
 * Toasts load after the app has: nothing needs one until someone's done something, and the first
 * screen shouldn't wait for them. What offers one waits until they're on screen to hear it.
 */
const LazyToaster = lazy(() => import("@unicron/ui/sonner").then((m) => ({ default: m.Toaster })));
let markShown = () => {};
const shown = new Promise<void>((resolve) => (markShown = resolve));
function Shown() {
  useEffect(() => markShown(), []);
  return null;
}

export function UndoToaster(props: ComponentProps<typeof ToasterType>) {
  return (
    <Suspense fallback={null}>
      <LazyToaster {...props} />
      <Shown />
    </Suspense>
  );
}

async function toaster() {
  const [{ toast }] = await Promise.all([import("sonner"), shown]);
  return toast;
}

/** Long enough to notice and reach; it pauses while hovered or focused. */
export const UNDO_MS = 6_000;

/** Said when an Undo itself doesn't go through, so the reader knows it's still done. */
const UNDO_FAILED = "Couldn't undo that. Check your connection and try again.";

/**
 * Something reversible has already happened. Says so, with Undo. Dialogs are only for what can't be
 * undone; everything else acts at once and offers this.
 */
export async function offerUndo(what: string, undo: () => Promise<void>) {
  const toast = await toaster();
  toast(what, {
    duration: UNDO_MS,
    action: {
      label: "Undo",
      onClick: () => {
        undo().catch(() => toast.error(UNDO_FAILED));
      },
    },
  });
}

/**
 * Something the server can't take back, such as removing a source whose key never comes back. It
 * looks done at once, and is only done once Undo has had its time. Closing the app before then keeps it.
 * Returns nothing: `hide` and `show` put what's on screen right, and `commit` does it for real.
 */
export async function deferUntilUndoPasses({ what, hide, show, commit }: { what: string; hide: () => void; show: () => void; commit: () => Promise<void> }) {
  hide();
  const toast = await toaster();
  let undone = false;
  let done = false;
  const finish = () => {
    if (undone || done) return;
    done = true;
    commit().catch(() => {
      show();
      toast.error(`${what} didn't go through. Check your connection and try again.`);
    });
  };
  toast(what, {
    duration: UNDO_MS,
    action: {
      label: "Undo",
      onClick: () => {
        if (done) return;
        undone = true;
        show();
      },
    },
    onAutoClose: finish,
    onDismiss: finish,
  });
}
