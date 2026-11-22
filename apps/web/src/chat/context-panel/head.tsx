import { useMemo } from "react";
import { FloatButton, PageHead } from "@unicron/ui";
import { refocusSoon } from "../../shell/focus";
import { navigate } from "../../shell/navigation";
import { meta } from "../../shell/format";
import { useNeedsYou } from "../../tasks/tasks-state";
import { aliasLabel } from "../auto-alias";
import { useShownBeside } from "../beside";
import { useConversation } from "../conversation-state";
import { useContextControls, useConversationPanel, useListPanel } from "../panel-state";
import { notesPath } from "../route";
import { UNTITLED_CHAT } from "../title";
import { FOCUS } from "./workspace";

/**
 * The chat's head beside the chat list and the context panel (chat workspace 01 and 05; Warpcore
 * U-07, U-09): the overline `Chat // Work // lockdown // General`, the title, and the focus head's
 * two float buttons, each only while what it brings back is away: `chat` (**Show chats**) while the
 * list is hidden or a screen of its own, and `open-panel--right` (**Show context**) while the panel
 * is hidden beside the chat, or always where it is a sheet (medium width).
 */
export function ChatHead() {
  const { session, messages, alias } = useConversation();
  const list = useListPanel();
  const panel = { ...useConversationPanel(), ...useContextControls() };
  const waiting = useNeedsYou().sessions;
  const waitingHere = session !== null && (waiting ? waiting.has(session.id) : session.needsYou);
  const answeredBy = useMemo(() => [...messages].reverse().find((m) => m.role === "assistant" && m.alias)?.alias ?? alias, [alias, messages]);
  // Beside an open pane the head is the conversation's alone (chat workspace 06): closing the pane brings both back.
  const besideOpen = useShownBeside(session?.id ?? null) !== null;
  const listAway = !besideOpen && (list.mode === "pushed" || (list.mode === "pinned" && !list.open));
  const contextAway = !besideOpen && session !== null && (panel.placement === "sheet" || (panel.placement === "beside" && panel.state === "hidden"));

  const showContext = () => {
    if (panel.placement === "beside") {
      panel.ask("show");
      refocusSoon(FOCUS.tab);
    } else panel.setOpen(true);
  };

  return (
    <div className="shrink-0 px-3 pt-2 pb-4">
      <PageHead
        size="xs"
        overline={meta("Chat", session?.partition === "work" && "Work", session?.projectTag, answeredBy && aliasLabel(answeredBy))}
        title={session ? (session.title ?? UNTITLED_CHAT) : "New chat"}
        actions={
          listAway || contextAway || session?.projectId ? (
            <>
              {/* T2.7: what the chat's project knows. */}
              {session?.projectId && <FloatButton icon="notebook" label="Project notes" onClick={() => navigate(notesPath(session.projectId!))} />}
              {listAway && <FloatButton icon="chat" label="Show chats" aria-expanded={false} onClick={list.show} />}
              {contextAway && (
                <FloatButton
                  data-show-context=""
                  icon="open-panel--right"
                  label="Show context"
                  aria-expanded={panel.open}
                  mark={waitingHere ? { square: true, tone: "needs-you", label: "a task needs you" } : undefined}
                  onClick={showContext}
                />
              )}
            </>
          ) : undefined
        }
      />
    </div>
  );
}
