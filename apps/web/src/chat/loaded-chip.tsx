import { useState } from "react";
import { AdaptivePopover, FilterChip } from "@unicron/ui";
import { usedIn } from "@warpcore/contracts/chat-integration";
import { useConversation } from "./conversation-state";
import { LoadedList } from "./loaded-list";

/** Which integrations this chat uses (integrations canvas, "In a chat"). Nothing until a reply has used one. */
export function LoadedChip() {
  const { session } = useConversation();
  const [open, setOpen] = useState(false);
  const using = session ? usedIn(session) : [];
  if (!session || using.length === 0) return null;
  const label = using.length === 1 ? using[0]!.name : `${using.length} integrations`;
  return (
    <AdaptivePopover
      open={open}
      onOpenChange={setOpen}
      title="Used in this chat"
      side="top"
      align="start"
      trigger={
        <FilterChip kind="trigger" icon="cube" keepCase={using.length === 1} data-loaded-chip="" aria-label={using.length === 1 ? `Integration: ${label}` : `${label}: ${using.map((it) => it.name).join(", ")}`}>
          {label}
        </FilterChip>
      }
    >
      <LoadedList sessionId={session.id} using={using} onClose={() => setOpen(false)} />
    </AdaptivePopover>
  );
}
