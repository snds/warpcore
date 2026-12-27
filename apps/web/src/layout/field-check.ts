import { useCallback, useState } from "react";

/**
 * A form's main button stays on, and says what is missing in the fields themselves (Sean, 2026-12-22: no words under
 * a dialog's actions). Pressing it with something missing marks those fields (`asked`) and puts the cursor in the
 * first one; the marks clear as each is filled in, because each field works out its own error.
 */
export function useFieldCheck(formId: string) {
  const [asked, setAsked] = useState(false);
  /** True when the form may go. Otherwise it marks what is missing, and moves there once the marks are drawn. */
  const pass = useCallback(
    (ready: boolean) => {
      setAsked(!ready);
      if (!ready) requestAnimationFrame(() => document.getElementById(formId)?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return ready;
    },
    [formId],
  );
  return { asked, pass, clear: useCallback(() => setAsked(false), []) };
}

/** What an empty name field says. */
export const NAME_NEEDED = "Enter a name.";
