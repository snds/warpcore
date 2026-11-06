import { createContext, useContext } from "react";

/** How the conversation list is showing: beside the content, or in a sheet where there's no room. */
export type ListPanel = {
  mode: "pinned" | "sheet";
  open: boolean;
  toggle: () => void;
  /** For the conversation header to offer Settings where the app's own header is gone. */
  openSettings: () => void;
};

const ListPanelContext = createContext<ListPanel>({ mode: "sheet", open: false, toggle: () => {}, openSettings: () => {} });

export const ListPanelProvider = ListPanelContext.Provider;
export const useListPanel = () => useContext(ListPanelContext);

/** Whether the panel of what belongs to this conversation is showing. On a fold it always is. */
export type ConversationPanelState = {
  placement: "beside" | "fold" | "sheet";
  open: boolean;
  setOpen: (open: boolean) => void;
};

const ConversationPanelContext = createContext<ConversationPanelState>({ placement: "sheet", open: false, setOpen: () => {} });

export const ConversationPanelProvider = ConversationPanelContext.Provider;
export const useConversationPanel = () => useContext(ConversationPanelContext);
