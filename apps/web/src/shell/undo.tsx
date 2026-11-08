import { useEffect, useRef } from "react";
import { Button } from "@unicron/ui";

/** Long enough to notice and reach. */
export const UNDO_MS = 6_000;

/**
 * Something reversible has already happened. Says so where it happened, with Undo, which takes focus:
 * the control that did it has usually gone. Inline rather than a toast, because a toast outside a
 * sheet or dialog can't be reached while that's open. Dialogs are only for what can't be undone.
 */
export function UndoBar({ what, onUndo, onDone }: { what: string; onUndo: () => void; onDone: () => void }) {
  const undo = useRef<HTMLButtonElement>(null);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    undo.current?.focus({ preventScroll: true });
    const timer = setTimeout(() => done.current(), UNDO_MS);
    return () => clearTimeout(timer);
  }, [what]);
  return (
    <div role="status" className="flex shrink-0 items-center justify-between gap-2 rounded-lg bg-muted px-3 py-1.5 text-sm">
      <p className="min-w-0 truncate">{what}</p>
      <Button ref={undo} variant="outline" size="sm" onClick={onUndo}>
        Undo
      </Button>
    </div>
  );
}
