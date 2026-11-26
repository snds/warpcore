import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useViewport } from "@unicron/ui";
import { listFitsBesidePanel, listModeFor } from "../layout/layout";
import { goBack, navigate, registerBesidePane, useRoute } from "../shell/navigation";
import { besideFor, openBesideAt } from "./beside";
import { useConversation } from "./conversation-state";
import { CHATS_PATH, taskPath } from "./route";
import {
  CONTEXT_KEY,
  CONTEXT_TAB_KEY,
  LEGACY_PANEL_KEY,
  listGivesWay,
  nextState,
  stateAfterShowingList,
  storedState,
  shownTabFor,
  storedTab,
  type ContextAsk,
  type ContextState,
  type ChatPlace,
  type ContextTab,
} from "./context-panel/state";

/**
 * How the chat list is showing: a column beside the chat, a screen of its own (`/chats`) at medium
 * width, or a sheet where there's no room for either.
 */
export type ListPanel = {
  mode: "pinned" | "pushed" | "sheet";
  /** The chat wears the phone's head (the Chat menu): a phone, a short screen, a book-pose fold. */
  phoneHead: boolean;
  open: boolean;
  /**
   * The list over the content, as a sheet from the side, while a pane is open beside the chat (Warpcore 12): asking
   * for the list never closes the pane. Escape or a pick puts it away.
   */
  overlay: boolean;
  toggle: () => void;
  /** Brings the list into view, if it isn't. */
  show: () => void;
  /** The sheet, or the pushed screen, has done its job: a chat was chosen. A pinned list stays. */
  dismiss: () => void;
};

const ListPanelContext = createContext<ListPanel>({ mode: "sheet", phoneHead: true, open: false, overlay: false, toggle: () => {}, show: () => {}, dismiss: () => {} });

export const ListPanelProvider = ListPanelContext.Provider;
export const useListPanel = () => useContext(ListPanelContext);

/**
 * The context panel of the open chat (Warpcore U-09). Beside the chat it is open, a rail, or hidden,
 * kept on the device; as a sheet (medium width, a phone) it is open or not; on a fold it always is.
 */
export type ConversationPanelState = {
  placement: "beside" | "fold" | "sheet";
  /** The panel shows its tabs: open beside the chat, the sheet up, or on a fold. */
  open: boolean;
  /** Beside the chat, open or back to the rail; as a sheet, up or down. */
  setOpen: (open: boolean) => void;
  /** Cmd or Ctrl + period: open it, or put it back (to the rail beside the chat). On a fold it's always open. */
  toggle: () => void;
  /**
   * A task of this chat that was asked to be shown in the panel (the shell's needs-you block in its
   * own chat): the panel opens on its Tasks tab, where the chat's waiting task has its block.
   */
  taskId: string | null;
  setTaskId: (taskId: string | null) => void;
  /** Goes to a task from outside its conversation: its address, `/tasks/<id>`. */
  showTask: (sessionId: string, taskId: string) => void;
  pendingTask: { sessionId: string; taskId: string } | null;
  clearPendingTask: () => void;
  /** Someone asked to make a doc or a task, which today starts in a conversation's panel. */
  pendingCreate: "doc" | "task" | null;
  requestCreate: (kind: "doc" | "task") => void;
  clearPendingCreate: () => void;
  /** How other devices' cursors name this person. */
  viewer: string | null | undefined;
};

const nothing = () => {};
const ConversationPanelContext = createContext<ConversationPanelState>({
  placement: "sheet",
  open: false,
  setOpen: nothing,
  toggle: nothing,
  taskId: null,
  setTaskId: nothing,
  showTask: nothing,
  pendingTask: null,
  clearPendingTask: nothing,
  pendingCreate: null,
  requestCreate: nothing,
  clearPendingCreate: nothing,
  viewer: null,
});

export const ConversationPanelProvider = ConversationPanelContext.Provider;
export const useConversationPanel = () => useContext(ConversationPanelContext);

/** The context panel's own state beside the chat (Warpcore U-09), and its tab, both kept on the device. */
export type ContextControls = {
  /** Beside the chat: open, rail (the default) or hidden. */
  state: ContextState;
  /** What the panel's own controls, the rail's foot and the focus head ask for. */
  ask: (ask: ContextAsk) => void;
  tab: ContextTab;
  setTab: (tab: ContextTab) => void;
};
const ContextControlsContext = createContext<ContextControls>({ state: "hidden", ask: nothing, tab: "tasks", setTab: nothing });
export const useContextControls = () => useContext(ContextControlsContext);

const LIST_KEY = "warpcore.listCollapsed";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
const readFlag = (key: string) => read(key) === "1";

/** Where a project's panel state is kept; a chat in no project uses the device's own key. */
export const contextScope = (projectId: string | null) => (projectId ? `${CONTEXT_KEY}.${projectId}` : CONTEXT_KEY);
/** A project not seen yet opens with its panel, which holds its threads (TH.5); a chat in no project takes the device's choice. */
const storedFor = (scope: string) => storedState(read(scope) ?? (scope === CONTEXT_KEY ? read(CONTEXT_KEY) : "open"), read(LEGACY_PANEL_KEY));

/** Where a chat is, for its tabs: a project's own chat, a thread in a project, or neither. */
export const chatPlace = (session: { kind?: string; projectId?: string | null } | null): ChatPlace =>
  session?.kind === "project_chat" ? "project" : session?.projectId ? "thread" : "chat";

/**
 * The chat list's and the chat panel's state, kept above every section: what's remembered on the
 * device (the list hidden, the panel open), and what's open in the panel. It sits above the layout,
 * so a rotation, or a visit to another section, loses none of it.
 */
export function ChatPanelsProvider({ viewer, children }: { viewer: string | null | undefined; children: ReactNode }) {
  const { width, widthClass, short, detailPlacement } = useViewport();
  const route = useRoute();
  const { session } = useConversation();
  const [collapsed, setCollapsed] = useState(() => readFlag(LIST_KEY));
  const [sheetOpen, setSheetOpen] = useState(false);
  const [overlay, setOverlay] = useState(false);
  // The panel's state is kept for each project (Warpcore 3c): a project's chats open with the panel as that project
  // last left it. A project not seen yet, and a chat in no project, take the device's own choice.
  const scope = contextScope(session?.projectId ?? null);
  const [kept, setKept] = useState(() => ({ scope, state: storedFor(scope) }));
  const state = kept.scope === scope ? kept.state : storedFor(scope);
  const setState = useCallback(
    (next: ContextState | ((was: ContextState) => ContextState)) =>
      setKept((was) => {
        const from = was.scope === scope ? was.state : storedFor(scope);
        return { scope, state: typeof next === "function" ? next(from) : next };
      }),
    [scope],
  );
  const [tab, setTab] = useState<ContextTab>(() => storedTab(read(CONTEXT_TAB_KEY)));
  // Not remembered: a sheet covering everything is a poor thing to come back to.
  const [panelSheetOpen, setPanelSheetOpen] = useState(false);
  const [taskId, setShownTask] = useState<string | null>(null);
  // A task from elsewhere opens at its own address now, so nothing waits for its conversation.
  const pendingTask: ConversationPanelState["pendingTask"] = null;
  const [pendingCreate, setPendingCreate] = useState<ConversationPanelState["pendingCreate"]>(null);

  useEffect(() => {
    try {
      localStorage.setItem(LIST_KEY, collapsed ? "1" : "0");
      localStorage.setItem(CONTEXT_TAB_KEY, tab);
    } catch {
      // Not remembered. It opens as it does the first time.
    }
  }, [collapsed, tab]);
  // Written only when it's set, under the project it was set in, so moving to another project never copies one's state to the other.
  useEffect(() => {
    try {
      localStorage.setItem(kept.scope, kept.state);
      if (kept.scope !== CONTEXT_KEY) localStorage.setItem(CONTEXT_KEY, kept.state);
    } catch {
      // Not remembered.
    }
  }, [kept]);

  // A phone's list is the pushed `/chats` screen, as at medium width (Warpcore U-06). A short screen and a
  // book-pose fold keep the sheet that `listModeFor` gives them.
  const mode = widthClass === "compact" && !short && detailPlacement !== "fold" ? "pushed" : listModeFor({ width, widthClass, short, detailPlacement });

  /*
   * The pane beside the chat (Warpcore U-10) takes over `openBeside`, so a page, a canvas or note, a
   * diff or a task opens next to its chat. On a phone a page is a pushed screen of this chat; the
   * others open at their own addresses there (the fallbacks), as the brief has it.
   */
  const phone = widthClass === "compact" || short;
  useEffect(
    () =>
      registerBesidePane((request) => {
        if (!request.chat) return false;
        const beside = besideFor(request.kind, request.id);
        if (!beside || (phone && beside.kind !== "page")) return false;
        openBesideAt(request.chat, beside);
        return true;
      }),
    [phone],
  );
  // Expanded, the list gives the pane its room while it shows (chat workspace 06).
  const besideShown = route.kind === "session" && route.beside !== null && mode === "pinned";

  // A pinned list and its sheet are the same list, so moving between them shouldn't leave a sheet open.
  useEffect(() => {
    if (mode !== "sheet") setSheetOpen(false);
  }, [mode]);
  useEffect(() => {
    if (detailPlacement !== "sheet") setPanelSheetOpen(false);
  }, [detailPlacement]);

  const onChats = route.kind === "chats";
  // In an expanded window under 1280 px the panel, once open beside a chat, has the list's room.
  const crowded = mode === "pinned" && detailPlacement === "beside" && !listFitsBesidePanel({ width });
  const givenWay = listGivesWay({ crowded, state }) && session !== null;

  const list = useMemo<ListPanel>(() => {
    const show = () => {
      if (mode === "pinned") {
        // The list and the pane don't stand side by side: with a pane open, the list comes over the content and the pane stays (Warpcore 12).
        if (besideShown) {
          setOverlay(true);
          return;
        }
        setCollapsed(false);
        if (givenWay) setState((was) => stateAfterShowingList({ crowded: true, state: was }));
      } else if (mode === "pushed") navigate(CHATS_PATH);
      else setSheetOpen(true);
    };
    const hide = () => {
      if (overlay) setOverlay(false);
      else if (mode === "pinned") setCollapsed(true);
      else if (mode === "pushed") {
        if (onChats) goBack("/");
      } else setSheetOpen(false);
    };
    const open = mode === "pinned" ? !collapsed && !givenWay && !besideShown : mode === "pushed" ? onChats : sheetOpen;
    const shownOver = overlay && besideShown;
    return {
      mode,
      phoneHead: mode === "sheet" || widthClass === "compact",
      open: open || shownOver,
      overlay: shownOver,
      show,
      toggle: () => (open || shownOver ? hide() : show()),
      dismiss: () => {
        setSheetOpen(false);
        setOverlay(false);
      },
    };
  }, [besideShown, collapsed, givenWay, mode, onChats, overlay, route, sheetOpen, widthClass]);

  const clearPendingTask = nothing;
  const clearPendingCreate = useCallback(() => setPendingCreate(null), []);
  const showTask = useCallback((_sessionId: string, id: string) => navigate(taskPath(id)), []);
  const ask = useCallback((asked: ContextAsk) => setState((was) => nextState(was, asked)), [setState]);
  const setTaskId = useCallback((id: string | null) => {
    setShownTask(id);
    if (id) setTab("tasks");
  }, []);
  const setBesideOpen = useCallback((open: boolean) => setState(open ? "open" : "hidden"), [setState]);
  const toggle = useCallback(() => {
    if (detailPlacement === "beside") setState((was) => (was === "open" ? "hidden" : "open"));
    else if (detailPlacement === "sheet") setPanelSheetOpen((was) => !was);
  }, [detailPlacement, setState]);

  const besideOpenFlag = state === "open";
  // Each kind of chat has its own tabs (TH.5): the kept choice shows as the nearest one here, and comes back where it fits.
  const shownTab: ContextTab = shownTabFor(tab, chatPlace(session));
  const controls = useMemo<ContextControls>(() => ({ state, ask, tab: shownTab, setTab }), [ask, state, shownTab]);
  const panel = useMemo<ConversationPanelState>(
    () => ({
      placement: detailPlacement,
      open: detailPlacement === "beside" ? besideOpenFlag : detailPlacement === "sheet" ? panelSheetOpen : true,
      setOpen: detailPlacement === "beside" ? setBesideOpen : setPanelSheetOpen,
      toggle,
      taskId,
      setTaskId,
      showTask,
      pendingTask,
      clearPendingTask,
      pendingCreate,
      requestCreate: setPendingCreate,
      clearPendingCreate,
      viewer,
    }),
    [besideOpenFlag, clearPendingCreate, clearPendingTask, detailPlacement, panelSheetOpen, pendingCreate, pendingTask, setBesideOpen, setTaskId, showTask, taskId, toggle, viewer],
  );

  return (
    <ListPanelProvider value={list}>
      <ConversationPanelProvider value={panel}>
        <ContextControlsContext.Provider value={controls}>{children}</ContextControlsContext.Provider>
      </ConversationPanelProvider>
    </ListPanelProvider>
  );
}
