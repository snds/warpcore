import { useEffect } from "react";
import { AppFrameColumn } from "@unicron/ui";
import { api } from "../chat/api";
import { useConversationPanel } from "../chat/panel-state";
import { DOCS_PATH, sessionPath, type Route } from "../chat/route";
import { navigate } from "../shell/navigation";
import { ShellNotices } from "../shell/notices";
import { DocsList } from "./docs-list";

/**
 * A doc's own address, `/docs/<id>?chat=<conversation>`. Until Docs has its own reader, a doc still
 * opens where it always has: in its conversation's panel. So this address hands over to the
 * conversation, in place, and Back from there returns to the list. A link without the conversation
 * (`/docs/<id>`) finds it in the list of every doc; one it can't find lands on the list.
 */
function useDocInItsChat(route: Route) {
  const { requestDoc } = useConversationPanel();
  const id = route.kind === "doc" ? route.id : null;
  const chat = route.kind === "doc" ? route.chat : null;
  useEffect(() => {
    if (!id) return;
    let current = true;
    const open = (sessionId: string) => {
      requestDoc(sessionId, id);
      navigate(sessionPath(sessionId), { replace: true });
    };
    if (chat) open(chat);
    else {
      api.library({}).then(
        (items) => {
          if (!current) return;
          const item = items.find((i) => i.id === id);
          if (item) open(item.sessionId);
          else navigate(DOCS_PATH, { replace: true });
        },
        () => {
          if (current) navigate(DOCS_PATH, { replace: true });
        },
      );
    }
    return () => {
      current = false;
    };
  }, [chat, id, requestDoc]);
}

/** The Docs section: every canvas and note, from every conversation. Today's list; its reader comes with the redesign. */
export function DocsSection({ route }: { route: Route }) {
  useDocInItsChat(route);
  return (
    <AppFrameColumn>
      <div className="flex h-full min-h-0 min-w-0 flex-col">
        <ShellNotices />
        <div className="flex min-h-0 min-w-0 flex-1">{route.kind === "docs" && <DocsList />}</div>
      </div>
    </AppFrameColumn>
  );
}
