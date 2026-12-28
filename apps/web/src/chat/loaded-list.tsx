import { useState } from "react";
import { Button, ListRow } from "@unicron/ui";
import type { ChatIntegration } from "@warpcore/contracts";
import type { PartKind } from "@warpcore/contracts/integrations";
import { Tile } from "../settings/integrations/shared";
import { PART_KINDS } from "../settings/integrations/words";
import { useToast, useUndoToast } from "../shell/toasts";
import { wordsFor } from "./api";
import { useConversation } from "./conversation-state";
import { settingsPath } from "./route";

const partsOf = ({ kinds }: ChatIntegration) => {
  const words = kinds.map((kind) => (kind === "docs" ? kind : (PART_KINDS[kind as PartKind]?.one ?? kind))).join(", ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The chat's integrations, each one press from being left out of it. */
export function LoadedList({ sessionId, using, onClose }: { sessionId: string; using: ChatIntegration[]; onClose: () => void }) {
  const { changeSession } = useConversation();
  const toast = useToast();
  const undoToast = useUndoToast();
  const [busy, setBusy] = useState<string | null>(null);
  const change = (id: string, out: boolean) => changeSession(sessionId, { integration: { id, out } });
  const leaveOut = async ({ id, name }: ChatIntegration) => {
    setBusy(id);
    try {
      await change(id, true);
      // Closed first: on a phone the sheet would cover Undo.
      onClose();
      undoToast({ what: `${name} left out of this chat`, undo: () => void change(id, false).catch((err: unknown) => toast(wordsFor(err))) });
    } catch (err) {
      toast("Couldn't leave it out", { description: wordsFor(err) });
    } finally {
      setBusy(null);
    }
  };
  return (
    <div role="list" aria-label="Used in this chat">
      {using.map((it) => (
        <ListRow
          key={it.id}
          role="listitem"
          size="compact"
          leading={<Tile name={it.name} />}
          title={it.name}
          detail={partsOf(it)}
          href={settingsPath("integrations", it.id)}
          action={
            <Button variant="outline" size="sm" aria-label={`Leave out ${it.name}`} loading={busy === it.id} onClick={() => void leaveOut(it)}>
              Leave out
            </Button>
          }
        />
      ))}
    </div>
  );
}
