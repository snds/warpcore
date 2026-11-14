import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useViewport } from "@unicron/ui";
import { listFitsBesidePanel, listModeFor } from "../layout/layout";
import { goBack, navigate, useRoute } from "../shell/navigation";
import { useConversation } from "./conversation-state";
import { CHATS_PATH, docPath, taskPath } from "./route";

/**
 * How the chat list is showing: a column beside the chat, a screen of its own (`/chats`) at medium
 * width, or a sheet where there's no room for either.
 */
export type ListPanel = {
  mode: "pinned" | "pushed" | "sheet";
  open: boolean;
  toggle: () => void;
  /** Brings the list into view, if it isn't. */
  show: () => void;
  /** The sheet, or the pushed screen, has done its job: a chat was chosen. A pinned list stays. */
  dismiss: () => void;
};

const ListPanelContext = createContext<ListPanel>({ mode: "sheet", open: false, toggle: () => {}, show: () => {}, dismiss: () => {} });

export const ListPanelProvider = ListPanelContext.Provider;
export const useListPanel = () => useContext(ListPanelContext);

/** Whether the panel of what belongs to this conversation is showing. On a fold it always is. */
export type ConversationPanelState = {
  placement: "beside" | "fold" | "sheet";
  open: boolean;
  setOpen: (open: boolean) => void;
  /** The canvas open in it. Kept up here so a rotation, which rebuilds the panel, doesn't close it. */
  docId: string | null;
  setDocId: (docId: string | null) => void;
  /** Goes to a doc from outside its conversation: its address, `/docs/<id>?chat=<conversation>`. */
  showDoc: (sessionId: string, docId: string) => void;
  /** Asks for a doc in its conversation's panel, once that conversation has opened. */
  requestDoc: (sessionId: string, docId: string) => void;
  /** A doc asked for by `requestDoc`, until its conversation has opened. */
  pendingDoc: { sessionId: string; docId: string } | null;
  clearPendingDoc: () => void;
  /** The task open in it, which takes it over as a canvas does. */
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
  docId: null,
  setDocId: nothing,
  showDoc: nothing,
  requestDoc: nothing,
  pendingDoc: null,
  clearPendingDoc: nothing,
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

const LIST_KEY = "warpcore.listCollapsed";
const PANEL_KEY = "warpcore.panelOpen";

function readFlag(key: string) {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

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
  const [besideOpen, setBesideOpen] = useState(() => readFlag(PANEL_KEY));
  // Not remembered: a sheet covering everything is a poor thing to come back to.
  const [panelSheetOpen, setPanelSheetOpen] = useState(false);
  const [docId, setDocId] = useState<string | null>(null);
  const [pendingDoc, setPendingDoc] = useState<ConversationPanelState["pendingDoc"]>(null);
  const [taskId, setTaskId] = useState<string | null>(null);
  // A task from elsewhere opens at its own address now, so nothing waits for its conversation.
  const pendingTask: ConversationPanelState["pendingTask"] = null;
  const [pendingCreate, setPendingCreate] = useState<ConversationPanelState["pendingCreate"]>(null);

  useEffect(() => {
    try {
      localStorage.setItem(LIST_KEY, collapsed ? "1" : "0");
      localStorage.setItem(PANEL_KEY, besideOpen ? "1" : "0");
    } catch {
      // Not remembered. It opens as it does the first time.
    }
  }, [collapsed, besideOpen]);

  const mode = listModeFor({ width, widthClass, short, detailPlacement });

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
  const givenWay = crowded && besideOpen && session !== null;

  const list = useMemo<ListPanel>(() => {
    const show = () => {
      if (mode === "pinned") {
        setCollapsed(false);
        if (givenWay) setBesideOpen(false);
      } else if (mode === "pushed") navigate(CHATS_PATH);
      else setSheetOpen(true);
    };
    const hide = () => {
      if (mode === "pinned") setCollapsed(true);
      else if (mode === "pushed") {
        if (onChats) goBack("/");
      } else setSheetOpen(false);
    };
    const open = mode === "pinned" ? !collapsed && !givenWay : mode === "pushed" ? onChats : sheetOpen;
    return { mode, open, show, toggle: () => (open ? hide() : show()), dismiss: () => setSheetOpen(false) };
  }, [collapsed, givenWay, mode, onChats, sheetOpen]);

  const clearPendingDoc = useCallback(() => setPendingDoc(null), []);
  const requestDoc = useCallback((sessionId: string, id: string) => setPendingDoc({ sessionId, docId: id }), []);
  const clearPendingTask = nothing;
  const clearPendingCreate = useCallback(() => setPendingCreate(null), []);
  const showDoc = useCallback((sessionId: string, id: string) => navigate(docPath(id, sessionId)), []);
  const showTask = useCallback((_sessionId: string, id: string) => navigate(taskPath(id)), []);

  const panel = useMemo<ConversationPanelState>(
    () => ({
      placement: detailPlacement,
      open: detailPlacement === "beside" ? besideOpen : detailPlacement === "sheet" ? panelSheetOpen : true,
      setOpen: detailPlacement === "beside" ? setBesideOpen : setPanelSheetOpen,
      docId,
      setDocId,
      showDoc,
      requestDoc,
      pendingDoc,
      clearPendingDoc,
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
    [besideOpen, clearPendingCreate, clearPendingDoc, clearPendingTask, detailPlacement, docId, panelSheetOpen, pendingCreate, pendingDoc, pendingTask, requestDoc, showDoc, showTask, taskId, viewer],
  );

  return (
    <ListPanelProvider value={list}>
      <ConversationPanelProvider value={panel}>{children}</ConversationPanelProvider>
    </ListPanelProvider>
  );
}
