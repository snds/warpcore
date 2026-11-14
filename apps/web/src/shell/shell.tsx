import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AppFrame,
  AppFrameBottomRow,
  AppFrameColumn,
  AppFrameCompanion,
  AppFrameList,
  AppFrameMain,
  AppFrameTopBar,
  AppFrameTopRow,
  AppLockup,
  FloatButton,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  useAppFrame,
  useViewport,
} from "@unicron/ui";
import { MeResponse } from "@warpcore/contracts";
import { Conversation } from "../chat/conversation";
import { ConversationList } from "../chat/conversation-list";
import { ConversationPanel } from "../chat/conversation-panel";
import { ConversationProvider, useConversation } from "../chat/conversation-state";
import { listModeFor } from "../layout/layout";
import { useTheme } from "../theme";
import { placeFromAddress, useOpenSettingsRequests, type SettingsPlace } from "../settings/open-settings";
import { SettingsSheet } from "../settings/settings-sheet";
import { ConversationPanelProvider, ListPanelProvider, useConversationPanel, type ConversationPanelState } from "./list-panel";
import { Library } from "../library/library";
import { MonitorBanner } from "../monitor/monitor-banner";
import { NewVersionBanner } from "./new-version";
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
    <AppFrameCompanion open={panel.open && session !== null} onOpenChange={panel.setOpen} title="Conversation panel" id="warpcore.panel" detail={<ConversationPanel />}>
      <section aria-label="Conversation" className="flex h-full min-w-0 flex-1 flex-col bg-surface-slot">
        <h2 className="sr-only">Conversation</h2>
        <Conversation />
      </section>
    </AppFrameCompanion>
  );
}

/**
 * Everything that depends on which place the person is in, so it can see the conversation's state.
 *
 * A stand-in until the shell is rebuilt (the redesign's shell slice). Unicron 1.0 took away the pivot
 * column, the header and the floating nav capsule, and its frame parts now pick where they draw by
 * themselves. So this is one tree of them, as plain as it can be with every place still reachable:
 *
 * - Tablets and desktops: `AppFrameTopBar` holds the lockup, the places and Settings. It stands in for
 *   the pivot column, and for the header a book-pose fold had.
 * - Phones: `AppFrameTopRow` holds the lockup and Settings, in place of the header; `AppFrameBottomRow`
 *   holds the places, in place of the capsule. On a short screen the frame moves both to its trailing
 *   column by itself.
 * - The places are float buttons in a plain nav, which is what 1.0 turns the old `AppFrameNav` into.
 *   The nav is written here because that deprecated part can't stand as a column on a short screen,
 *   and its items no longer draw the count of tasks that need you.
 * - `AppFrameList` is the conversation list beside the content (it was `AppFrameSidebar`), and
 *   `AppFrameColumn` is the content.
 */
function Places({ viewer, listMode, collapsed, setCollapsed, sheetOpen, setSheetOpen, onSettings }: {
  viewer: string | null | undefined;
  listMode: ReturnType<typeof listModeFor>;
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  sheetOpen: boolean;
  setSheetOpen: (open: boolean) => void;
  onSettings: () => void;
}) {
  const { place, openLibrary, openTasks, openConversations } = useConversation();
  const { count: needsYou } = useNeedsYou();
  const { layout } = useAppFrame();
  // A square, not the count: Unicron draws a count as "01" and names it "1", which fails the rule that a
  // control's name holds its visible text. The count is in the name, and in the Tasks place.
  const waiting = needsYou ? ({ square: true, tone: "needs-you", label: `${needsYou} waiting for you` } as const) : undefined;
  const inConversations = place === "conversations";
  // A phone: the bottom row along the foot, or the frame's trailing column on a short screen.
  const phone = layout === "phone" || layout === "rail";
  // Unicron's floating rows are 48 high, and its top bar's buttons 44.
  const size = phone ? "l" : "m";

  const goConversations = () => {
    setCollapsed(false);
    if (!inConversations) openConversations();
  };
  // Unrelated places, one at a time. What belongs to a conversation is in its panel instead.
  const places = (
    <nav aria-label="Places" className={layout === "rail" ? "flex flex-col gap-2" : phone ? "flex flex-1 justify-center gap-2" : "flex gap-2"}>
      <FloatButton size={size} icon="chat" label="Conversations" current={inConversations ? "page" : undefined} onClick={goConversations} />
      <FloatButton size={size} icon="task" label="Tasks" current={place === "tasks" ? "page" : undefined} onClick={openTasks} mark={waiting} />
      <FloatButton size={size} icon="document" label="Library" current={place === "library" ? "page" : undefined} onClick={openLibrary} />
    </nav>
  );
  const lockup = <AppLockup name="Warpcore" />;
  const settings = <FloatButton size={size} label="Settings" icon="settings" onClick={onSettings} />;

  return (
    <>
      <AppFrameTopBar lockup={lockup} tabs={places} actions={settings} />
      <AppFrameTopRow lockup={lockup} actions={settings} />

      <Sheet open={inConversations && listMode === "sheet" && sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="left" aria-label="Conversation list">
          <SheetHeader>
            <SheetTitle>Conversations</SheetTitle>
          </SheetHeader>
          <ConversationList viewer={viewer} onChosen={() => setSheetOpen(false)} />
        </SheetContent>
      </Sheet>

      <AppFrameMain>
        {inConversations && listMode === "pinned" && !collapsed && (
          <AppFrameList size="narrow" role="complementary" aria-label="Conversation list">
            {/* The list scrolls inside itself, with who's signed in held at its foot, so it needs the column's height. */}
            <div className="flex h-full min-h-0 flex-col">
              <ConversationList viewer={viewer} onCollapse={() => setCollapsed(true)} />
            </div>
          </AppFrameList>
        )}
        <AppFrameColumn>
          {/* A tabletop fold measures up from what sits under the content, and 1.0's frame no longer says what that is. */}
          <div className={`flex h-full min-h-0 min-w-0 flex-col ${phone ? "[--app-frame-below:var(--app-frame-bottom-clear)]" : "[--app-frame-below:--spacing(6)]"}`}>
            <NewVersionBanner />
            <MonitorBanner />
            <div className="flex min-h-0 min-w-0 flex-1">{inConversations ? <ConversationArea /> : place === "tasks" ? <TasksPlace /> : <Library />}</div>
          </div>
        </AppFrameColumn>
      </AppFrameMain>

      <AppFrameBottomRow tabs={places} />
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
  // Back from a provider's sign-in page: Settings opens where it was left.
  const [arrivedAt] = useState(placeFromAddress);
  const [settingsOpen, setSettingsOpen] = useState(arrivedAt !== null);
  const [settingsPlace, setSettingsPlace] = useState<SettingsPlace | null>(arrivedAt);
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

  const listMode = listModeFor({ width, short, detailPlacement });

  // A pinned list and its sheet are the same list, so moving between them shouldn't leave a sheet open.
  useEffect(() => {
    if (listMode === "pinned") setSheetOpen(false);
  }, [listMode]);
  useEffect(() => {
    if (detailPlacement !== "sheet") setPanelSheetOpen(false);
  }, [detailPlacement]);

  const openSettings = useCallback(() => {
    setSettingsPlace(null);
    setSettingsOpen(true);
  }, []);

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
    // On a book-pose fold 1.0's desktop shell has gutters outside its fold grid, so nothing in it lands on
    // the fold. Its phone shell has none, so the conversation and its panel still take a side each.
    <AppFrame data-width={widthClass} layout={detailPlacement === "fold" ? "phone" : undefined}>
      {/* Above the layout, so changing it never interrupts a reply. */}
      <ConversationProvider>
        <NeedsYouProvider>
          <ListPanelProvider value={list}>
            <PanelProvider panel={panel} onShowDoc={openPanel}>
              <SettingsSheet open={settingsOpen} onOpenChange={setSettingsOpen} theme={theme} onTheme={setTheme} viewer={viewer} place={settingsPlace} />
              <Places viewer={viewer} listMode={listMode} collapsed={collapsed} setCollapsed={setCollapsed} sheetOpen={sheetOpen} setSheetOpen={setSheetOpen} onSettings={openSettings} />
            </PanelProvider>
          </ListPanelProvider>
        </NeedsYouProvider>
      </ConversationProvider>
    </AppFrame>
  );
}
