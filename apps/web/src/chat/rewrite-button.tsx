import { useState } from "react";
import { IconButton } from "@unicron/ui";
import { api } from "./api";
import { useConversation } from "./conversation-state";
import { useToast, useUndoToast } from "../shell/toasts";

/**
 * pi-desktop's rewrite-my-prompt, in the composer's tools row: the draft goes to the chat's model once and comes
 * back clearer, as the new draft, with Undo. Nothing is sent. Useful for a dictated phone draft.
 */
/** The rewrite itself, for the composer's + menu: whether it can run now, and the run. */
export function useRewrite(): { can: boolean; busy: boolean; rewrite: () => Promise<void> } {
  const { alias, draft, setDraft, session } = useConversation();
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const offerUndo = useUndoToast();
  const words = draft.trim();
  const rewrite = async () => {
    if (!session) return;
    if (!alias || !words || busy) return;
    const before = draft;
    setBusy(true);
    try {
      const next = await api.rewrite(session.id, alias, words);
      if (!next) {
        toast("The draft couldn't be rewritten. It's as you left it.");
        return;
      }
      setDraft(next);
      offerUndo({ what: "Draft rewritten", undo: () => setDraft(before) });
    } catch {
      toast("The draft couldn't be rewritten. It's as you left it.");
    } finally {
      setBusy(false);
    }
  };
  return { can: !!session && !!alias && !!words && !busy, busy, rewrite };
}

export function RewriteButton() {
  const { session } = useConversation();
  const { can, busy, rewrite } = useRewrite();
  if (!session) return null;
  return <IconButton icon="text--creation" size="icon-sm" label="Rewrite my draft" disabled={!can} aria-busy={busy || undefined} onClick={() => void rewrite()} />;
}
