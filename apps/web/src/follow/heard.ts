import { useEffect } from "react";

/** Another device changed a choice, and this one has it now. */
export const CHOICES_HEARD = "warpcore:choices-heard";

/** For what keeps a choice on screen: reads it again when another device changed it. `read` must stay the same function. */
export function useHeard(read: () => void) {
  useEffect(() => {
    window.addEventListener(CHOICES_HEARD, read);
    return () => window.removeEventListener(CHOICES_HEARD, read);
  }, [read]);
}
