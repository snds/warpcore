import { FloatButton } from "@unicron/ui";
import { refocusSoon } from "../../shell/focus";
import { useNeedsYou } from "../../tasks/tasks-state";
import { useShownBeside } from "../beside";
import { useConversation } from "../conversation-state";
import { useContextControls, useConversationPanel } from "../panel-state";
import { UNTITLED_CHAT } from "../title";
import { FOCUS } from "./workspace";

/**
 * The chat's head beside the context panel (chat workspace 01 and 05; Warpcore U-07, U-09): the chat's
 * name for a screen reader (drawn once, in the title row), and `open-panel--right` (**Show context**)
 * where the panel is a sheet (medium width). The chats are the sidebar's (T1.11), so the head has no way to them of its own.
 */
export function ChatHead() {
  const { session } = useConversation();
  const panel = { ...useConversationPanel(), ...useContextControls() };
  const waiting = useNeedsYou().sessions;
  const waitingHere = session !== null && (waiting ? waiting.has(session.id) : session.needsYou);
  // Beside an open pane the head is the conversation's alone (chat workspace 06): closing the pane brings both back.
  const besideOpen = useShownBeside(session?.id ?? null) !== null;
  // TH.5: beside the chat, the title row shows and hides the panel; the head keeps the way to a sheet.
  const contextAway = !besideOpen && session !== null && panel.placement === "sheet";

  const showContext = () => {
    if (panel.placement === "beside") {
      panel.ask("show");
      refocusSoon(FOCUS.tab);
    } else panel.setOpen(true);
  };

  // The chat's name is said once, in the title row, where its menu is (page review, 2026-11-28: "Titles said three
  // times"). The h1 stays for a screen reader; what is drawn here is only the way to the panel where it is a sheet.
  return (
    <div className={contextAway ? "flex shrink-0 items-center justify-end px-3 pt-2 pb-2" : "contents"}>
      <h1 className="sr-only">{session ? (session.title ?? UNTITLED_CHAT) : "New chat"}</h1>
      {
        // One way to the panel (QA): the title row's toggle beside the chat, this only where the panel is a sheet.
        // What the project knows is the panel's Context tab, with Open notes.
        contextAway ? (
          <FloatButton
            data-show-context=""
            icon="open-panel--right"
            label="Show context"
            aria-expanded={panel.open}
            mark={waitingHere ? { square: true, tone: "needs-you", label: "a task needs you" } : undefined}
            onClick={showContext}
          />
        ) : null
      }
    </div>
  );
}
