import { useMemo, useState, type ReactNode } from "react";
import type { Session, UpdateSessionRequest } from "@warpcore/contracts";
import { ApiFailure } from "../chat/api";
import type { ChatRowHost, RowAction } from "../chat/chat-row";
import { useConversation } from "../chat/conversation-state";
import { DeleteDialog, ProjectDialog, RenameDialog } from "../chat/list-dialogs";
import { projectsIn } from "../chat/list-view";
import { UNTITLED } from "../chat/title";
import { UndoBar } from "../shell/undo";

const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");

type Asking = { kind: "rename" | "project" | "delete"; session: Session } | null;

/**
 * What a chat's row needs around it to keep its menu in Search, as it has in the chat list: Rename,
 * Project and Delete ask in a dialog; Pin, Unpin, Archive and Unarchive happen at once, with Undo
 * for the two that take something away. `onChanged` runs after each, so the results are asked for
 * again. `notices` goes above the results, and `dialogs` anywhere.
 */
export function useChatActions(onChanged: () => void): { host: ChatRowHost; notices: ReactNode; dialogs: ReactNode } {
  const { sessions, changeSession, deleteSession } = useConversation();
  const [asking, setAsking] = useState<Asking>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The last reversible thing done here, offered back until Undo has had its time. */
  const [undoable, setUndoable] = useState<{ what: string; back: () => Promise<void> } | null>(null);
  const projects = useMemo(() => projectsIn(sessions), [sessions]);

  const change = async (id: string, patch: UpdateSessionRequest) => {
    await changeSession(id, patch);
    onChanged();
  };

  const onAction = (target: Session, action: RowAction) => {
    if (action === "rename" || action === "project" || action === "delete") {
      setAsking({ kind: action, session: target });
      return;
    }
    setProblem(null);
    const patch = action === "pin" ? { pinned: !target.pinnedAt } : { archived: !target.archivedAt };
    const name = target.title ?? UNTITLED;
    const undo =
      patch.archived === true
        ? { what: `Archived ${name}`, back: () => change(target.id, { archived: false }) }
        : patch.pinned === false
          ? { what: `Unpinned ${name}`, back: () => change(target.id, { pinned: true }) }
          : null;
    change(target.id, patch).then(
      () => setUndoable(undo),
      (err: unknown) => setProblem(wordsFor(err)),
    );
  };

  const notices = (
    <>
      {undoable && (
        <UndoBar
          what={undoable.what}
          onDone={() => setUndoable(null)}
          onUndo={() => {
            const { back } = undoable;
            setUndoable(null);
            back().catch((err: unknown) => setProblem(wordsFor(err)));
          }}
        />
      )}
      {problem && (
        <p role="alert" className="type-caption text-critical-text">
          {problem}
        </p>
      )}
    </>
  );

  const close = () => setAsking(null);
  const dialogs = (
    <>
      {asking?.kind === "rename" && <RenameDialog session={asking.session} onClose={close} onChange={change} />}
      {asking?.kind === "project" && <ProjectDialog session={asking.session} projects={projects} onClose={close} onChange={change} />}
      {asking?.kind === "delete" && (
        <DeleteDialog
          session={asking.session}
          onClose={close}
          onDelete={async (id) => {
            await deleteSession(id);
            onChanged();
          }}
        />
      )}
    </>
  );

  return { host: { onAction }, notices, dialogs };
}
