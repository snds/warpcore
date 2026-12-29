import { useState } from "react";
import { AdaptivePopover, Banner, Button } from "@unicron/ui";
import { droppedIn, limitedBy } from "@warpcore/contracts/chat-integration";
import { LimitRows } from "../settings/integrations/limits";
import { navigate } from "../shell/navigation";
import { useToast } from "../shell/toasts";
import { api, wordsFor } from "./api";
import { useConversation } from "./conversation-state";
import { sessionPath } from "./route";

/** A chat that read a clear risk (safer sources canvas, "Limits on actions"): one line says so, and the way out is a new chat. */
export function ChatLimits() {
  const { session, alias, live, refreshSessions } = useConversation();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const parts = session ? limitedBy(session) : [];
  if (!session) return null;
  if (parts.length === 0) {
    const without = droppedIn(session);
    return without.length ? <Banner tone="info" size="compact" icon="checkmark" title={`Continued without ${without.length === 1 ? without[0] : `${without.length} clear risks`}`} /> : null;
  }
  const goOn = async () => {
    setBusy(true);
    try {
      const { session: made, waits } = await api.continueWithout(session.id);
      // The person's last words had their answer here, which stayed behind: the new chat answers them again.
      if (waits && alias) await api.startReply(made.id, alias).catch(() => null);
      void refreshSessions();
      navigate(sessionPath(made.id));
    } catch (err) {
      toast("Couldn't start a new chat", { description: wordsFor(err) });
      setBusy(false);
    }
  };
  return (
    <Banner
      tone="warning"
      size="compact"
      icon="locked"
      title={`Extra limits are on, because this chat read ${parts.length === 1 ? parts[0] : `${parts.length} clear risks`}.`}
      action={
        <AdaptivePopover
          open={open}
          onOpenChange={setOpen}
          title="Limits in this chat"
          side="top"
          align="end"
          trigger={
            <Button variant="secondary" size="sm">
              See them
            </Button>
          }
        >
          <div className="flex flex-col gap-3">
            <LimitRows parts={parts} />
            <div className="flex">
              <Button variant="secondary" size="sm" loading={busy} disabled={Boolean(live)} onClick={() => void goOn()}>
                Continue in a new chat
              </Button>
            </div>
          </div>
        </AdaptivePopover>
      }
    />
  );
}
