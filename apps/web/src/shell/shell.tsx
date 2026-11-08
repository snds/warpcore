import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AppFrame,
  AppFrameDetail,
  AppFrameHeader,
  AppFrameMain,
  AppFrameNav,
  AppFrameNavEnd,
  AppFrameNavItem,
  AppFramePivot,
  AppFramePivotEnd,
  AppFrameSidebar,
  Button,
  Icon,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  ToggleGroup,
  ToggleGroupItem,
  useViewport,
} from "@unicron/ui";
import { MeResponse } from "@warpcore/contracts";
import { Conversation } from "../chat/conversation";
import { ConversationList } from "../chat/conversation-list";
import { ConversationPanel } from "../chat/conversation-panel";
import { ConversationProvider, useConversation } from "../chat/conversation-state";
import { listModeFor, navigationFor } from "../layout/layout";
import { useTheme } from "../theme";
import { useOpenSettingsRequests, type SettingsPlace } from "../settings/open-settings";
import { SettingsSheet } from "../settings/settings-sheet";
import { ConversationPanelProvider, ListPanelProvider, useConversationPanel, type ConversationPanelState } from "./list-panel";
import { Library } from "../library/library";
import { MonitorBanner } from "../monitor/monitor-banner";
import { NewVersionBanner } from "./new-version";
import { UndoToaster } from "./undo";
import { TasksPlace } from "../tasks/tasks-place";
import { NeedsYouProvider, useNeedsYou } from "../tasks/tasks-state";

function useViewer() {
  const [viewer, setViewer] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    fetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => setViewer(body ? MeResponse.parse(body).identity.email : null))
      .catch(() => setViewer(null));
  }, []);
  return viewer;
}

const LIST_KEY = "warpcore.listCollapsed";
const PANEL_KEY = "warpcore.panelOpen";

function readFlag(key: string) {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

/** A conversation and what belongs to it. There's no panel without a conversation for it to belong to. */
function ConversationArea() {
  const { session } = useConversation();
  const panel = useConversationPanel();
  const { setDocId, pendingDoc, clearPendingDoc, setTaskId, pendingTask, clearPendingTask } = panel;
  const sessionId = session?.id ?? null;
  // A canvas or task belongs to its conversation, so it doesn't stay open beside another one.
  const [shownFor, setShownFor] = useState(sessionId);
  if (shownFor !== sessionId) {
    setShownFor(sessionId);
    setDocId(null);
    setTaskId(null);
  }
  // Asked for from the Tasks place, and its conversation has now opened.
  useEffect(() => {
    if (!pendingTask || pendingTask.sessionId !== sessionId) return;
    setTaskId(pendingTask.taskId);
    clearPendingTask();
  }, [clearPendingTask, pendingTask, sessionId, setTaskId]);
  // Asked for from the Library, and its conversation has now opened.
  useEffect(() => {
    if (!pendingDoc || pendingDoc.sessionId !== sessionId) return;
    setDocId(pendingDoc.docId);
    clearPendingDoc();
  }, [clearPendingDoc, pendingDoc, sessionId, setDocId]);
  return (
    <AppFrameDetail open={panel.open && session !== null} onOpenChange={panel.setOpen} title="Conversation panel" id="warpcore.panel" detail={<ConversationPanel />}>
      <section aria-label="Conversation" className="flex h-full min-w-0 flex-1 flex-col bg-surface-slot">
        <h2 className="sr-only">Conversation</h2>
        <Conversation />
      </section>
    </AppFrameDetail>
  );
}

/** Everything that depends on which place the person is in, so it can see the conversation's state. */
function Places({ nav, viewer, listMode, collapsed, setCollapsed, sheetOpen, setSheetOpen, settingsButton }: {
  nav: ReturnType<typeof navigationFor>;
  viewer: string | null | undefined;
  listMode: ReturnType<typeof listModeFor>;
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  sheetOpen: boolean;
  setSheetOpen: (open: boolean) => void;
  settingsButton: ReactNode;
}) {
  const { place, openLibrary, openTasks, openConversations } = useConversation();
  const { count: needsYou } = useNeedsYou();
  const tasksLabel = needsYou ? `Tasks, ${needsYou} need${needsYou === 1 ? "s" : ""} you` : "Tasks";
  const inConversations = place === "conversations";

  const goConversations = () => {
    setCollapsed(false);
    if (!inConversations) openConversations();
  };
  const items = (
    <>
      <AppFrameNavItem icon="forum" label="Conversations" current={inConversations} onClick={goConversations} />
      <AppFrameNavItem icon="task_alt" label={tasksLabel} current={place === "tasks"} onClick={openTasks} data-needs-you={needsYou ? "true" : undefined} />
      <AppFrameNavItem icon="library_books" label="Library" current={place === "library"} onClick={openLibrary} />
    </>
  );

  return (
    <>
      {nav === "pivot" && (
        // Unrelated places, one at a time. What belongs to a conversation is in its panel instead.
        <AppFramePivot aria-label="Places">
          {items}
          <AppFramePivotEnd>{settingsButton}</AppFramePivotEnd>
        </AppFramePivot>
      )}

      {inConversations && listMode === "pinned" && !collapsed && (
        <AppFrameSidebar aria-label="Conversation list">
          <ConversationList viewer={viewer} onCollapse={() => setCollapsed(true)} />
        </AppFrameSidebar>
      )}

      <Sheet open={inConversations && listMode === "sheet" && sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="left" aria-label="Conversation list">
          <SheetHeader>
            <SheetTitle>Conversations</SheetTitle>
          </SheetHeader>
          <ConversationList viewer={viewer} onChosen={() => setSheetOpen(false)} />
        </SheetContent>
      </Sheet>

      {nav !== "pivot" && (
        <AppFrameHeader>
          <span className="font-semibold tracking-tight">Warpcore</span>
          {nav === "toggle" && (
            <ToggleGroup
              aria-label="Places"
              value={[place]}
              onValueChange={(next: unknown[]) => {
                if (next[0] === "library") openLibrary();
                if (next[0] === "tasks") openTasks();
                if (next[0] === "conversations") goConversations();
              }}
            >
              <ToggleGroupItem value="conversations">Conversations</ToggleGroupItem>
              <ToggleGroupItem value="tasks" aria-label={tasksLabel} data-needs-you={needsYou ? "true" : undefined}>
                Tasks
              </ToggleGroupItem>
              <ToggleGroupItem value="library">Library</ToggleGroupItem>
            </ToggleGroup>
          )}
          <span className="ml-auto truncate text-sm text-muted-foreground" aria-live="polite">
            {viewer === undefined ? "" : viewer ?? "Not signed in"}
          </span>
          {settingsButton}
        </AppFrameHeader>
      )}

      <AppFrameMain>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <NewVersionBanner />
          <MonitorBanner />
          <div className="flex min-h-0 min-w-0 flex-1">{inConversations ? <ConversationArea /> : place === "tasks" ? <TasksPlace /> : <Library />}</div>
        </div>
      </AppFrameMain>

      {nav === "app-nav" && (
        <AppFrameNav aria-label="Places">
          {items}
          {/* The header is gone when this is a rail, and Settings has to live somewhere. */}
          <AppFrameNavEnd>{settingsButton}</AppFrameNavEnd>
        </AppFrameNav>
      )}
    </>
  );
}

/** Opening a doc from elsewhere needs the conversation's own `open`, which only exists under its provider. */
function PanelProvider({
  panel,
  onShowDoc,
  children,
}: {
  panel: Omit<ConversationPanelState, "showDoc" | "showTask"> & { requestDoc: (sessionId: string, docId: string) => void; requestTask: (sessionId: string, taskId: string) => void };
  onShowDoc: () => void;
  children: ReactNode;
}) {
  const { open } = useConversation();
  const value = useMemo<ConversationPanelState>(
    () => ({
      ...panel,
      showDoc: (sessionId, docId) => {
        panel.requestDoc(sessionId, docId);
        onShowDoc();
        void open(sessionId);
      },
      showTask: (sessionId, taskId) => {
        panel.requestTask(sessionId, taskId);
        onShowDoc();
        void open(sessionId);
      },
    }),
    [onShowDoc, open, panel],
  );
  return <ConversationPanelProvider value={value}>{children}</ConversationPanelProvider>;
}

export function Shell() {
  const { width, widthClass, short, detailPlacement } = useViewport();
  const [theme, setTheme] = useTheme();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPlace, setSettingsPlace] = useState<SettingsPlace | null>(null);
  useOpenSettingsRequests(
    useCallback((place: SettingsPlace) => {
      setSettingsPlace(place);
      setSettingsOpen(true);
    }, []),
  );
  const [collapsed, setCollapsed] = useState(() => readFlag(LIST_KEY));
  const [sheetOpen, setSheetOpen] = useState(false);
  const [besideOpen, setBesideOpen] = useState(() => readFlag(PANEL_KEY));
  // Not remembered: a sheet covering everything is a poor thing to come back to.
  const [panelSheetOpen, setPanelSheetOpen] = useState(false);
  const [docId, setDocId] = useState<string | null>(null);
  const [pendingDoc, setPendingDoc] = useState<ConversationPanelState["pendingDoc"]>(null);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [pendingTask, setPendingTask] = useState<ConversationPanelState["pendingTask"]>(null);
  const viewer = useViewer();

  useEffect(() => {
    try {
      localStorage.setItem(LIST_KEY, collapsed ? "1" : "0");
      localStorage.setItem(PANEL_KEY, besideOpen ? "1" : "0");
    } catch {
      // Not remembered. It opens as it does the first time.
    }
  }, [collapsed, besideOpen]);

  const space = { width, widthClass, short, detailPlacement };
  const nav = navigationFor(space);
  const listMode = listModeFor(space);

  // A pinned list and its sheet are the same list, so moving between them shouldn't leave a sheet open.
  useEffect(() => {
    if (listMode === "pinned") setSheetOpen(false);
  }, [listMode]);
  useEffect(() => {
    if (detailPlacement !== "sheet") setPanelSheetOpen(false);
  }, [detailPlacement]);

  const settingsButton = (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Settings"
      onClick={() => {
        setSettingsPlace(null);
        setSettingsOpen(true);
      }}
    >
      <Icon name="settings" />
    </Button>
  );

  const list = {
    mode: listMode,
    open: listMode === "pinned" ? !collapsed : sheetOpen,
    toggle: () => (listMode === "pinned" ? setCollapsed((c) => !c) : setSheetOpen((o) => !o)),
  };

  const clearPendingDoc = useCallback(() => setPendingDoc(null), []);
  const requestDoc = useCallback((sessionId: string, id: string) => setPendingDoc({ sessionId, docId: id }), []);
  const clearPendingTask = useCallback(() => setPendingTask(null), []);
  const requestTask = useCallback((sessionId: string, id: string) => setPendingTask({ sessionId, taskId: id }), []);
  const openPanel = useCallback(() => {
    if (detailPlacement === "beside") setBesideOpen(true);
    else setPanelSheetOpen(true);
  }, [detailPlacement]);

  const panel = {
    placement: detailPlacement,
    open: detailPlacement === "beside" ? besideOpen : detailPlacement === "sheet" ? panelSheetOpen : true,
    setOpen: detailPlacement === "beside" ? setBesideOpen : setPanelSheetOpen,
    docId,
    setDocId,
    pendingDoc,
    clearPendingDoc,
    requestDoc,
    taskId,
    setTaskId,
    pendingTask,
    clearPendingTask,
    requestTask,
    viewer,
  };

  return (
    <AppFrame data-width={widthClass}>
      {/* Undo, after something reversible. At the bottom, where a thumb is, and the same on every size. */}
      <UndoToaster theme={theme} position="bottom-center" />
      {/* Above the layout, so changing it never interrupts a reply. */}
      <ConversationProvider>
        <NeedsYouProvider>
          <ListPanelProvider value={list}>
            <PanelProvider panel={panel} onShowDoc={openPanel}>
              <SettingsSheet open={settingsOpen} onOpenChange={setSettingsOpen} theme={theme} onTheme={setTheme} viewer={viewer} place={settingsPlace} />
              <Places nav={nav} viewer={viewer} listMode={listMode} collapsed={collapsed} setCollapsed={setCollapsed} sheetOpen={sheetOpen} setSheetOpen={setSheetOpen} settingsButton={settingsButton} />
            </PanelProvider>
          </ListPanelProvider>
        </NeedsYouProvider>
      </ConversationProvider>
    </AppFrame>
  );
}
