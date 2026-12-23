import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AdaptiveMenu,
  AdaptiveMenuItem,
  AdaptiveMenuSeparator,
  AppFrameColumn,
  AppFrameInset,
  AppFramePageHead,
  Banner,
  Button,
  EmptyState,
  FilterChip,
  FilterChipGroup,
  FloatButton,
  SectionHeader,
  Skeleton,
  useViewport,
  type SwipeRowAction,
} from "@unicron/ui";
import type { Session, UpdateSessionRequest } from "@warpcore/contracts";
import { api, ApiFailure, Offline } from "./api";
import { useConversation } from "./conversation-state";
import { ChatRow, ChatRowHostProvider, type ChatRowHost, type RowAction } from "./chat-row";
import { NEW_PATH, pathFor, sessionPath } from "./route";
import { arrange, CHATS_CAP, cleared, filterWords, isFiltered, projectsIn, readView, recentProjects, saveView, type ListView } from "./list-view";
import { ListViewMenu } from "./list-view-menu";
import { cappedCount, meta } from "../shell/format";
import { refocusSoon } from "../shell/focus";
import { useSectionRefresh } from "../shell/refresh";
import { ShellNotices } from "../shell/notices";
import { useToast, useUndoToast } from "../shell/toasts";
import { UNTITLED_CHAT } from "./title";
import { PageAction } from "../shell/page-action";
import { navigate } from "../shell/navigation";

// The three layers load on first use: most visits never rename, tag or delete a chat, and the list is in the first load.
const RenameDialog = lazy(() => import("./list-dialogs").then((m) => ({ default: m.RenameDialog })));
const ProjectDialog = lazy(() => import("./list-dialogs").then((m) => ({ default: m.ProjectDialog })));
const DeleteQuestion = lazy(() => import("./list-dialogs").then((m) => ({ default: m.DeleteQuestion })));

/** A failed action, in the server's words when it sent any (Warpcore 4.0). The same words as the layers'. */
const wordsFor = (err: unknown) =>
  err instanceof ApiFailure ? err.message : err instanceof Offline ? "You're offline. Try again when you're back." : "That didn't go through. Check your connection and try again.";

type Dialog = { kind: "rename" | "project" | "delete"; session: Session } | null;

/**
 * Where the list is: the 270 px column beside the chat (from 1024 px), a sheet over the chat (a short
 * screen, a book-pose fold), or the pushed `/chats` screen (a phone, medium width).
 */
export type ListPlacement = "column" | "sheet" | "screen";

/** A touch screen: rows swipe, and their overflow button always shows (decisions §10). */
function useCoarsePointer() {
  const query = "(pointer: coarse)";
  const [coarse, setCoarse] = useState(() => typeof window !== "undefined" && (window.matchMedia?.(query).matches ?? false));
  useEffect(() => {
    const list = window.matchMedia?.(query);
    if (!list) return;
    const hear = () => setCoarse(list.matches);
    list.addEventListener("change", hear);
    return () => list.removeEventListener("change", hear);
  }, []);
  return coarse;
}

/**
 * The chats list (Warpcore U-06): find a chat and keep the list tidy. A head `Chats · 14` with View
 * options (and Hide chats in the column); while a filter is on, the filter line with Clear; Pinned
 * first, then the sections `arrange()` makes; each row a `ChatRow` with its menu (Rename, Project, Pin
 * or Unpin, Archive or Unarchive, Delete) and, on a touch screen, its swipes; the capped foot. Finding
 * a chat by its words is Search's job (the top bar, `/`, or the screen's search button).
 */
export function ConversationList({ placement, onChosen, onCollapse }: { placement: ListPlacement; onChosen?: () => void; onCollapse?: () => void }) {
  const { sessions, session, open, startNew, changeSession, deleteSession, refreshSessions, unread } = useConversation();
  // The screen's chips (coverage canvas, Chats list): Unread is for now only, never remembered.
  const [onlyUnread, setOnlyUnread] = useState(false);
  const { widthClass } = useViewport();
  const phone = widthClass === "compact";
  const coarse = useCoarsePointer();
  const [view, setViewState] = useState<ListView>(readView);
  // The archived view's own read: null until it answers.
  const [archived, setArchived] = useState<Session[] | null>(null);
  const [archivedFailed, setArchivedFailed] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [more, setMore] = useState<Session | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // A reversible thing done here is offered back in a toast, with Undo (Warpcore U-04).
  const offerUndo = useUndoToast();
  const toast = useToast();
  // Where focus goes when the row it was on goes away: the head's first control.
  const start = useRef<HTMLDivElement>(null);
  const firstControl = () => start.current?.querySelector<HTMLElement>("button") ?? null;
  const refocus = () => refocusSoon(firstControl);
  const rowLink = (id: string) => document.querySelector<HTMLElement>(`[data-session="${id}"] a`);

  const setView = (next: ListView) => {
    setViewState(next);
    saveView(next);
  };

  const loadArchived = useCallback(
    () =>
      api.archivedSessions().then(
        (list) => {
          setArchived(list);
          setArchivedFailed(false);
        },
        () => setArchivedFailed(true),
      ),
    [],
  );

  useEffect(() => {
    if (view.archived) void loadArchived();
    else {
      setArchived(null);
      setArchivedFailed(false);
    }
  }, [loadArchived, view.archived]);

  // Check again: the list (or the archived one) and the shell's own reads. A pull on a phone runs the same.
  const checkAgain = useCallback(async () => {
    setProblem(null);
    try {
      await (view.archived ? api.archivedSessions().then(setArchived) : refreshSessions());
      setRefreshFailed(false);
      if (view.archived) setArchivedFailed(false);
    } catch {
      if (view.archived && archived === null) setArchivedFailed(true);
      else setRefreshFailed(true);
    }
  }, [archived, refreshSessions, view.archived]);

  const everything = useMemo(() => [...sessions, ...(archived ?? [])], [archived, sessions]);
  const projects = useMemo(() => projectsIn(everything), [everything]);
  const hasWork = useMemo(() => view.partition === "work" || everything.some((s) => s.partition === "work"), [everything, view.partition]);
  // A project's own chat that nothing was said in yet (opened from its page and left) isn't a chat to list.
  const said = useMemo(() => sessions.filter((s) => !(s.kind === "project_chat" && s.lastSeq === 0)), [sessions]);
  const listed = view.archived ? (archived ?? []) : onlyUnread ? said.filter((s) => unread.has(s.id)) : said;
  const unreadCount = useMemo(() => sessions.filter((s) => unread.has(s.id)).length, [sessions, unread]);
  const sections = useMemo(() => arrange(listed, view), [listed, view]);
  const capped = listed.length >= CHATS_CAP;
  const counted = cappedCount(listed.length, CHATS_CAP);

  const change = async (id: string, patch: UpdateSessionRequest) => {
    // On its own screen (`/chats`) the person is working in the list: archiving the open chat leaves them there (Warpcore 17).
    await changeSession(id, patch, { stay: placement === "screen" });
    if (view.archived) await loadArchived();
  };

  const onAction = (target: Session, action: RowAction) => {
    if (action === "link") {
      // The chat's address, to paste anywhere: it opens this chat for anyone signed in as the person.
      const url = `${window.location.origin}${sessionPath(target.id)}`;
      if (!navigator.clipboard?.writeText) return void toast("Couldn't copy the link.");
      navigator.clipboard.writeText(url).then(
        () => toast("Link copied"),
        () => toast("Couldn't copy the link."),
      );
      return;
    }
    if (action === "rename" || action === "project" || action === "delete") {
      setDialog({ kind: action, session: target });
      return;
    }
    setProblem(null);
    const patch = action === "pin" ? { pinned: !target.pinnedAt } : { archived: !target.archivedAt };
    const wasOpen = target.id === session?.id;
    const name = target.title ?? UNTITLED_CHAT;
    // Archive and unpin happen at once. Undo puts it back as it was, open again if it was open.
    const undo =
      patch.archived === true
        ? {
            what: `Archived ${name}`,
            back: async () => {
              await change(target.id, { archived: false });
              if (wasOpen) await open(target.id);
            },
          }
        : patch.pinned === false
          ? { what: `Unpinned ${name}`, back: () => change(target.id, { pinned: true }) }
          : null;
    change(target.id, patch).then(
      () => {
        if (!undo) {
          refocusSoon(() => rowLink(target.id) ?? firstControl());
          return;
        }
        // A toast can't be reached through an open sheet's scrim (Unicron's Toaster stands in the frame,
        // under every layer), so a list in a sheet makes way for its Undo.
        if (placement === "sheet") onChosen?.();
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

  // On a touch screen each row swipes: Pin or Unpin to the right; More, then Archive (Unarchive in the archived view) to the left.
  const swipe = (s: Session): { leading: SwipeRowAction; trailing: SwipeRowAction[] } => ({
    leading: { label: s.pinnedAt ? "Unpin" : "Pin", icon: "pin", tone: "neutral", reversible: true, onAction: () => onAction(s, "pin") },
    trailing: [
      { label: "More", icon: "overflow-menu--horizontal", tone: "neutral", onAction: () => setMore(s) },
      s.archivedAt
        ? { label: "Unarchive", icon: "reset", tone: "primary", reversible: true, onAction: () => onAction(s, "archive") }
        : { label: "Archive", icon: "archive", tone: "primary", reversible: true, onAction: () => onAction(s, "archive") },
    ],
  });

  // A row is a link to its chat. The list does the rest for it: its menu's actions, its swipes, and closing a sheet once one is chosen.
  const host: ChatRowHost = { onAction, onChosen: () => onChosen?.(), swipe: coarse ? swipe : undefined, onLongPress: coarse ? setMore : undefined, narrow: placement === "column" };

  const viewOptions = () => <ListViewMenu view={view} projects={projects} hasWork={hasWork} onChange={setView} />;
  const refresh = useSectionRefresh(checkAgain);

  // On its own screen the Archived chip already says so: the line names only the other filters.
  const words = filterWords(view).filter((w) => !(placement === "screen" && w === "Archived"));
  // When nothing matches, the empty state's own Clear is the one on screen.
  const noneMatch = sections.length === 0 && !(view.archived && archived === null);
  const filterLine = words.length > 0 && (
    <div className="flex min-h-8 items-center justify-between gap-2">
      <p className="min-w-0 truncate type-meta text-muted-foreground">{meta(...words)}</p>
      {!noneMatch && (
        <Button variant="ghost" size="sm" onClick={() => setView(cleared(view))}>
          Clear
        </Button>
      )}
    </div>
  );

  const notices = (
    <>
      {problem && (
        <p role="alert" className="type-caption text-critical-text">
          {problem}
        </p>
      )}
      {refreshFailed && (
        <Banner
          tone="critical"
          size="compact"
          title="Chats couldn't be checked."
          body="These may be out of date."
          action={
            <Button variant="secondary" size="sm" onClick={() => void checkAgain()}>
              Try again
            </Button>
          }
        />
      )}
    </>
  );

  // The 270 column takes Unicron's smaller empty title: the large one crowds it (Warpcore 17).
  const narrow = placement === "column" ? "sm" : undefined;
  let body: ReactNode;
  if (view.archived && archived === null && !archivedFailed) {
    body = (
      <div role="status" aria-busy="true" aria-label="Loading chats" className="flex flex-col gap-5">
        <Skeleton variant="row" />
        <Skeleton variant="row" />
        <Skeleton variant="row" />
      </div>
    );
  } else if (view.archived && archived === null) {
    body = <EmptyState size={narrow} tone="critical" title="Archived chats couldn't be loaded" body="Check your connection, then try again." actionLabel="Try again" onAction={() => void loadArchived()} />;
  } else if (sections.length === 0 && onlyUnread && !view.archived) {
    body = <EmptyState size={narrow} icon="chat" title="Nothing unread" actionLabel="Show all" onAction={() => setOnlyUnread(false)} />;
  } else if (sections.length === 0 && isFiltered(view)) {
    // The head above already says `Chats · 000`, so the empty state doesn't say it twice.
    body = <EmptyState size={narrow} title="Nothing here with these options" actionLabel="Clear" onAction={() => setView(cleared(view))} />;
  } else if (sections.length === 0) {
    // No action: the message box is on screen, or New chat is.
    body = <EmptyState size={narrow} icon="chat" title="No chats yet" actionLabel="New chat" actionIcon="add" onAction={() => navigate(NEW_PATH)} />;
  } else {
    body = (
      <div className="flex flex-col gap-6">
        {sections.map((section) => (
          <div key={section.label ?? "all"} role="group" aria-label={section.label ?? "Chats"} className="flex flex-col gap-2">
            {section.label && <SectionHeader title={section.label} level={3} />}
            {/* On a phone, each day's chats sit in one rounded group (page review, Chats on a phone). */}
            <div role="list" className={placement !== "column" ? "row-group" : undefined}>
              {section.sessions.map((s) => (
                // All chats is a page of its own: no chat is open beside it, so no row is the current one.
                <ChatRow key={s.id} session={s} selected={placement !== "screen" && s.id === session?.id} href={sessionPath(s.id)} />
              ))}
            </div>
          </div>
        ))}
        {capped && <p className="type-meta text-muted-foreground">Showing the newest {CHATS_CAP}. Search finds older ones.</p>}
      </div>
    );
  }

  const list = (
    <ChatRowHostProvider value={host}>
      <nav aria-label="Chats" className="flex flex-col gap-4">
        {body}
      </nav>
    </ChatRowHostProvider>
  );

  const layers = (
    <Suspense fallback={null}>
      {dialog?.kind === "rename" && <RenameDialog session={dialog.session} onClose={() => setDialog(null)} onChange={change} />}
      {dialog?.kind === "project" && <ProjectDialog session={dialog.session} projects={recentProjects(everything, { limit: 5 })} onClose={() => setDialog(null)} onChange={change} />}
      {dialog?.kind === "delete" && (
        <DeleteQuestion
          session={dialog.session}
          onClose={() => setDialog(null)}
          onDelete={async (id) => {
            await deleteSession(id);
            refocus();
            if (view.archived) await loadArchived();
          }}
        />
      )}
      {/* More, from a swipe: the row's whole menu as a sheet. Its trigger is the row's tile, so the menu's own is never shown. */}
      <AdaptiveMenu
        presentation="sheet"
        open={more !== null}
        onOpenChange={(next) => {
          if (next) return;
          const id = more?.id;
          setMore(null);
          if (id) refocusSoon(() => rowLink(id) ?? firstControl());
        }}
        overline="Chat"
        title={more ? (more.title ?? UNTITLED_CHAT) : "Chat"}
        trigger={<button type="button" hidden tabIndex={-1} aria-hidden="true" />}
      >
        {more && (
          <>
            <AdaptiveMenuItem icon="edit" onSelect={() => onAction(more, "rename")}>
              Rename
            </AdaptiveMenuItem>
            <AdaptiveMenuItem icon="folder" onSelect={() => onAction(more, "project")}>
              Project
            </AdaptiveMenuItem>
            <AdaptiveMenuItem icon="link" onSelect={() => onAction(more, "link")}>
              Copy link
            </AdaptiveMenuItem>
            <AdaptiveMenuItem icon="pin" onSelect={() => onAction(more, "pin")}>
              {more.pinnedAt ? "Unpin" : "Pin"}
            </AdaptiveMenuItem>
            <AdaptiveMenuItem icon={more.archivedAt ? "reset" : "archive"} onSelect={() => onAction(more, "archive")}>
              {more.archivedAt ? "Unarchive" : "Archive"}
            </AdaptiveMenuItem>
            <AdaptiveMenuSeparator />
            <AdaptiveMenuItem icon="trash-can" variant="destructive" onSelect={() => onAction(more, "delete")}>
              Delete
            </AdaptiveMenuItem>
          </>
        )}
      </AdaptiveMenu>
    </Suspense>
  );

  if (placement === "screen") {
    // On a phone, Chats is a tab: the shell keeps its top row and tab bar, and the head holds View options and New chat;
    // pulling the list down checks again (page review, 2026-11-28: at most two icons in a phone head). At medium width it is a pushed screen over the open chat.
    return (
      <AppFrameColumn aria-label="Chats" list={!phone} onRefresh={phone ? refresh.onRefresh : undefined}>
        <ShellNotices />
        <div ref={start} className="contents">
          <AppFramePageHead
            bar
            title="Chats"
            actions={
              phone ? (
                // Search and New on a phone (page review, Chats): the Search tab finds by project or word, and the chips
                // below take Unread and Archived, so the view menu stays on wider screens.
                <>
                  <FloatButton size="l" icon="search" label="Search chats" onClick={() => navigate(pathFor({ kind: "search", q: "", in: "chats" }))} />
                  <FloatButton size="l" icon="add" label="New chat" onClick={startNew} />
                </>
              ) : (
                <>
                  {viewOptions()}
                  <PageAction phone={false} icon="add" label="New chat" primary onClick={startNew} />
                </>
              )
            }
          />
        </div>
        <AppFrameInset>
          <div className="flex flex-col gap-4 pb-6">
            <FilterChipGroup
              overflow
              label="Show"
              value={view.archived ? "archived" : onlyUnread ? "unread" : "all"}
              onValueChange={(next) => {
                setOnlyUnread(next === "unread");
                if ((next === "archived") !== view.archived) setView({ ...view, archived: next === "archived" });
              }}
            >
              <FilterChip value="all">All</FilterChip>
              <FilterChip value="unread" count={unreadCount || undefined}>
                Unread
              </FilterChip>
              <FilterChip value="archived">Archived</FilterChip>
            </FilterChipGroup>
            {filterLine}
            {notices}
            {list}
          </div>
        </AppFrameInset>
        {layers}
      </AppFrameColumn>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div ref={start} className={`flex shrink-0 items-center justify-between gap-2 ${placement === "column" ? "pe-3" : ""}`}>
        {/* In a sheet the sheet's own title says Chats; the count still belongs to the list. */}
        <h2 className="type-overline text-muted-foreground">{"Chats"}</h2>
        <div className="flex items-center gap-2">
          {viewOptions()}
          {onCollapse && <FloatButton size="m" icon="chat" label="Hide chats" aria-expanded onClick={onCollapse} />}
        </div>
      </div>
      {(filterLine || problem || refreshFailed) && (
        <div className={`flex shrink-0 flex-col gap-2 ${placement === "column" ? "pe-3" : ""}`}>
          {filterLine}
          {notices}
        </div>
      )}
      <div className={`min-h-0 flex-1 overflow-y-auto pointer-fine:fade-y ${placement === "column" ? "pe-3 pb-6" : ""}`}>{list}</div>
      {layers}
    </div>
  );
}
