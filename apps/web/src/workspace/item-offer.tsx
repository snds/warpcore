import { AdaptiveDialog, Button, useAppFrame } from "@unicron/ui";
import { useConversation } from "../chat/conversation-state";
import { settingsPath } from "../chat/route";
import { navigate } from "../shell/navigation";
import { fixWords } from "./fix-words";
import { synapseComputer, useGlance } from "./glance";
import { closeOffer, type WorkspaceItem } from "./open-item";

/**
 * An item Synapse couldn't open here (./open-item): the way to put it right without Synapse. A chat does what Synapse
 * would. A sign-in is the person's own to renew, so that goes to Connectors, where Warpcore has its own.
 */
export function ItemOffer({ item }: { item: WorkspaceItem }) {
  const glance = useGlance();
  const { phone } = useAppFrame();
  const { askNew } = useConversation();
  const signIn = item.kind === "signin";
  const where = glance && synapseComputer(glance);
  const why = phone ? `Synapse opens on ${where || "a computer"}.` : "Synapse didn't open on this computer.";
  const instead = signIn
    ? "You can connect it in Warpcore instead."
    : item.kind === "proposals" || item.kind === "harness"
      ? item.kind === "harness" ? "The changes stay there. A chat here can help you decide." : "Its drafts stay there. A chat here can draft its own."
      : "A chat here can fix it the same way.";
  return (
    <AdaptiveDialog
      open
      onOpenChange={(open) => !open && closeOffer()}
      size="question"
      title={item.title}
      description={`${why} ${instead}`}
      footer={
        <>
          <Button variant="secondary" onClick={closeOffer}>
            Not now
          </Button>
          <Button
            onClick={() => {
              closeOffer();
              if (signIn) navigate(settingsPath("connectors"));
              else askNew(fixWords(item, glance?.workspace));
            }}
          >
            {signIn ? "Open Connectors" : item.kind === "harness" ? "Ask in a chat" : "Fix in a chat"}
          </Button>
        </>
      }
    />
  );
}
