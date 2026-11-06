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
