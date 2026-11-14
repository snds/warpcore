import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Icon } from "@unicron/ui";
import type { Session, UpdateSessionRequest } from "@warpcore/contracts";
import { api, ApiFailure } from "./api";
import { useConversation } from "./conversation-state";
import { DeleteDialog, ProjectDialog, RenameDialog } from "./list-dialogs";
import { ChatRow, ChatRowHostProvider, type ChatRowHost, type RowAction } from "./chat-row";
import { sessionPath } from "./route";
import { arrange, DEFAULT_VIEW, isFiltered, projectsIn, readView, saveView, type ListView } from "./list-view";
import { ListViewMenu } from "./list-view-menu";
import { useUndoToast } from "../shell/toasts";
import { UNTITLED } from "./title";
import { refocusSoon } from "../shell/focus";

const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");

type Dialog = { kind: "rename" | "project" | "delete"; session: Session } | null;

/** Every conversation, with New at the top. Shown beside the content, or in a sheet where there's no room. */
export function ConversationList({ viewer, onChosen, onCollapse }: { viewer: string | null | undefined; onChosen?: () => void; onCollapse?: () => void }) {
  const { sessions, session, open, startNew, changeSession, deleteSession } = useConversation();
  const [view, setViewState] = useState<ListView>(readView);
  const [archived, setArchived] = useState<Session[]>([]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // A reversible thing done here is offered back in a toast, with Undo (Warpcore U-04).
  const offerUndo = useUndoToast();
  // Where focus goes when the row it was on goes away.
  const start = useRef<HTMLDivElement>(null);
  const refocus = () => refocusSoon(() => start.current?.querySelector("button"));
  const firstControl = () => start.current?.querySelector<HTMLElement>("button") ?? null;

  const setView = (next: ListView) => {
    setViewState(next);
    saveView(next);
  };

  const loadArchived = () =>
    api.archivedSessions().then(setArchived, (err: unknown) => {
      setProblem(wordsFor(err));
    });

  useEffect(() => {
    if (view.archived) void loadArchived();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.archived]);

  const everything = useMemo(() => [...sessions, ...archived], [archived, sessions]);
  const projects = useMemo(() => projectsIn(everything), [everything]);
  const hasWork = useMemo(() => view.partition !== "all" || everything.some((s) => s.partition === "work"), [everything, view.partition]);
  const sections = useMemo(() => arrange(view.archived ? archived : sessions, view), [archived, sessions, view]);

  const change = async (id: string, patch: UpdateSessionRequest) => {
    await changeSession(id, patch);
    if (view.archived) await loadArchived();
  };

  const onAction = (target: Session, action: RowAction) => {
    if (action === "rename" || action === "project" || action === "delete") {
      setDialog({ kind: action, session: target });
      return;
    }
    setProblem(null);
    const patch = action === "pin" ? { pinned: !target.pinnedAt } : { archived: !target.archivedAt };
    const wasOpen = target.id === session?.id;
    // Archive and unpin happen at once. Undo puts it back as it was, open again if it was open.
    const undo =
      patch.archived === true
        ? { what: `Archived ${target.title ?? UNTITLED}`, back: async () => {
            await change(target.id, { archived: false });
            if (wasOpen) await open(target.id);
          } }
        : patch.pinned === false
          ? { what: `Unpinned ${target.title ?? UNTITLED}`, back: () => change(target.id, { pinned: true }) }
          : null;
    change(target.id, patch).then(
      () => {
        if (!undo) {
          refocus();
          return;
        }
        // A toast can't be reached through an open sheet's scrim (Unicron's Toaster stands in the frame,
        // under every layer), so a list in a sheet makes way for its Undo.
        onChosen?.();
        // The row's menu went with the row: Undo takes the focus, and when the toast leaves focus comes back to the list.
        offerUndo({
          what: undo.what,
          takeFocus: true,
          returnFocus: firstControl,
          undo: () => {
            refocus();
            undo.back().catch((err: unknown) => setProblem(wordsFor(err)));
          },
        });
      },
      (err: unknown) => setProblem(wordsFor(err)),
    );
  };

  // A row is a link to its chat. The list does the rest for it: its menu's actions, and closing a sheet once one is chosen.
  const host: ChatRowHost = { onAction, onChosen: () => onChosen?.() };
  const row = (s: Session) => <ChatRow key={s.id} session={s} selected={s.id === session?.id} href={sessionPath(s.id)} />;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
      {/* In a sheet, the sheet has its own title and close button. */}
      {onCollapse && (
        <div className="flex shrink-0 items-center justify-between gap-2 px-2 py-1">
          <span className="font-semibold tracking-tight">Warpcore</span>
          <Button variant="ghost" size="icon" aria-label="Hide conversations" aria-expanded onClick={onCollapse}>
            <Icon name="side-panel--close" />
          </Button>
        </div>
      )}

      {/* Finding a chat by its words is Search's job now (the top bar, or `/`). What's left here is how the list is sorted and filtered. */}
      <div ref={start} className="flex shrink-0 items-center gap-1">
        <div className="min-w-0 flex-1 *:w-full">
          <Button
            variant="outline"
            onClick={() => {
              startNew();
              onChosen?.();
            }}
          >
            <Icon name="add" data-icon="inline-start" />
            New conversation
          </Button>
        </div>
        <ListViewMenu view={view} projects={projects} hasWork={hasWork} onChange={setView} />
      </div>

      {problem && (
        <p role="alert" className="shrink-0 px-2 text-sm text-destructive">
          {problem}
        </p>
      )}

      {isFiltered(view) && (
        <div className="flex shrink-0 items-center justify-between gap-2 pl-2 text-xs text-muted-foreground">
          <span className="min-w-0 truncate">{[view.archived && "Archived", view.partition !== "all" && (view.partition === "work" ? "Work" : "Personal"), view.project].filter(Boolean).join(" · ")}</span>
          <Button variant="ghost" size="sm" onClick={() => setView({ ...view, partition: DEFAULT_VIEW.partition, project: DEFAULT_VIEW.project, archived: DEFAULT_VIEW.archived })}>
            Clear
          </Button>
        </div>
      )}

      <ChatRowHostProvider value={host}>
        <nav aria-label="Conversations" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          {sections.length === 0 ? (
            <p className="px-2 py-4 text-center text-sm text-muted-foreground">
              {isFiltered(view) ? "Nothing here with these filters." : "Your conversations will appear here."}
            </p>
          ) : (
            sections.map((section) => (
              <div key={section.label ?? "all"} role="group" aria-label={section.label ?? undefined} className="flex flex-col gap-1">
                {section.label && (
                  <p aria-hidden className="truncate px-2 text-xs font-medium text-muted-foreground">
                    {section.label}
                  </p>
                )}
                <div role="list">{section.sessions.map((s) => row(s))}</div>
              </div>
            ))
          )}
        </nav>
      </ChatRowHostProvider>

      {viewer !== undefined && <p className="shrink-0 truncate px-2 py-1 text-xs text-muted-foreground">{viewer ?? "Not signed in"}</p>}

      {dialog?.kind === "rename" && <RenameDialog session={dialog.session} onClose={() => setDialog(null)} onChange={change} />}
      {dialog?.kind === "project" && <ProjectDialog session={dialog.session} projects={projects} onClose={() => setDialog(null)} onChange={change} />}
      {dialog?.kind === "delete" && (
        <DeleteDialog
          session={dialog.session}
          onClose={() => setDialog(null)}
          onDelete={async (id) => {
            await deleteSession(id);
            refocus();
            if (view.archived) await loadArchived();
          }}
        />
      )}
    </div>
  );
}
