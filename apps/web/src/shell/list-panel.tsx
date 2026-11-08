import { createContext, useContext } from "react";

/** How the conversation list is showing: beside the content, or in a sheet where there's no room. */
export type ListPanel = {
  mode: "pinned" | "sheet";
  open: boolean;
  toggle: () => void;
};

const ListPanelContext = createContext<ListPanel>({ mode: "sheet", open: false, toggle: () => {} });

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
  /** Goes to a doc from outside its conversation: opens the conversation, then the panel on the doc. */
  showDoc: (sessionId: string, docId: string) => void;
  /** A doc asked for by `showDoc`, until its conversation has opened. */
  pendingDoc: { sessionId: string; docId: string } | null;
  clearPendingDoc: () => void;
  /** The task open in it, which takes it over as a canvas does. */
  taskId: string | null;
  setTaskId: (taskId: string | null) => void;
  /** Goes to a task from outside its conversation, as `showDoc` does for a doc. */
  showTask: (sessionId: string, taskId: string) => void;
  pendingTask: { sessionId: string; taskId: string } | null;
  clearPendingTask: () => void;
  /** How other devices' cursors name this person. */
  viewer: string | null | undefined;
};

const ConversationPanelContext = createContext<ConversationPanelState>({ placement: "sheet", open: false, setOpen: () => {}, docId: null, setDocId: () => {}, showDoc: () => {}, pendingDoc: null, clearPendingDoc: () => {}, taskId: null, setTaskId: () => {}, showTask: () => {}, pendingTask: null, clearPendingTask: () => {}, viewer: null });

export const ConversationPanelProvider = ConversationPanelContext.Provider;
export const useConversationPanel = () => useContext(ConversationPanelContext);
