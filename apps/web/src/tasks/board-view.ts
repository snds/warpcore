import { useState } from "react";

/** How a desktop's Board shows its work: as a list, or as a column for each group. A phone keeps the list. */
export type BoardView = "list" | "columns";

const VIEW_KEY = "warpcore.boardView";

/** The view the person left, remembered on this device, so coming back to the Board finds it as it was. */
export function useBoardView(): [BoardView, (view: BoardView) => void] {
  const [view, setView] = useState<BoardView>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === "columns" ? "columns" : "list";
    } catch {
      return "list";
    }
  });
  const choose = (next: BoardView) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Lasts as long as the page does.
    }
  };
  return [view, choose];
}
