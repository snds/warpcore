import { lazy, Suspense, useState, type ReactNode } from "react";
import { DropdownMenuItem, DropdownMenuSeparator, Icon } from "@unicron/ui";
import { useConversation } from "./conversation-state";
import { UNTITLED_CHAT } from "./title";
import { useUndoToast } from "../shell/toasts";

// The layers load on first use, as the list's do.
const RenameDialog = lazy(() => import("./list-dialogs").then((m) => ({ default: m.RenameDialog })));
const DeleteQuestion = lazy(() => import("./list-dialogs").then((m) => ({ default: m.DeleteQuestion })));

/**
 * The open chat's own menu, under its name in the title row (Warpcore page review, 2026-11-28: "Titles said
 * three times"; the name lives once, in the top bar, with a menu for rename, pin and delete, like Claude's chat
 * title). `items` go in the row's menu; `layers` are its Rename and Delete layers, drawn beside the row.
 * Null when no chat is open.
 */
export function useChatTitleMenu(): { items: ReactNode; layers: ReactNode } | null {
  const { session, changeSession, deleteSession } = useConversation();
  const offerUndo = useUndoToast();
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null);
  if (!session) return null;

  const pin = () => {
    const pinned = !session.pinnedAt;
    const name = session.title ?? UNTITLED_CHAT;
    void changeSession(session.id, { pinned }, { stay: true }).then(() => {
      // Unpinning is undone in place, as from the list.
      if (!pinned) offerUndo({ what: `Unpinned ${name}`, undo: () => void changeSession(session.id, { pinned: true }, { stay: true }) });
    });
  };

  const items = (
    <>
      <DropdownMenuItem onClick={() => setDialog("rename")}>
        <Icon name="edit" />
        Rename
      </DropdownMenuItem>
      <DropdownMenuItem onClick={pin}>
        <Icon name="pin" />
        {session.pinnedAt ? "Unpin" : "Pin"}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onClick={() => setDialog("delete")}>
        <Icon name="trash-can" />
        Delete
      </DropdownMenuItem>
    </>
  );

  const layers = (
    <Suspense fallback={null}>
      {dialog === "rename" && <RenameDialog session={session} onClose={() => setDialog(null)} onChange={(id, change) => changeSession(id, change, { stay: true })} />}
      {dialog === "delete" && <DeleteQuestion session={session} onClose={() => setDialog(null)} onDelete={deleteSession} />}
    </Suspense>
  );

  return { items, layers };
}
