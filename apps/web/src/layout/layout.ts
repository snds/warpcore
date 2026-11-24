import type { ViewportDetailPlacement, ViewportWidth } from "@unicron/ui";

/**
 * Warpcore's own layout rules: where the chat list goes, and when it gives way to the chat's panel.
 * How much space there is, what a device does to a screen, which shell draws (the top bar, or a
 * phone's floating rows) and where the panel goes are Unicron's (useViewport, AppFrame,
 * AppFrameCompanion). Pure functions only, so the rules are testable without a browser.
 */

/** List and two panes, at their narrowest. From here the list holds a column beside the chat. */
export const LIST_PINS_FROM = 1024;
/** Under this, an expanded window has room for the list or the chat's panel beside the chat, not both. */
export const LIST_BESIDE_PANEL_FROM = 1280;

export type LayoutState = {
  width?: number;
  widthClass: ViewportWidth;
  /** Height is scarce: a phone in landscape, or a folded iPhone Duo. */
  short: boolean;
  detailPlacement: ViewportDetailPlacement;
};

/**
 * Where the chat list goes.
 *
 * - `pushed`: a screen of its own at `/chats`, from 600 px. The sidebar lists the newest
 *   conversations (T1.11), so the list no longer keeps a column of its own beside the chat.
 * - `pinned`: the column beside the chat it was before the sidebar. No width gives it now; it stays
 *   in the type until the list's column code goes with Phase 4's project page.
 * - `sheet`: slides over from the side: a phone, a short screen however wide, and a book-pose fold,
 *   which a column would push things across.
 */
export function listModeFor(s: LayoutState): "pinned" | "pushed" | "sheet" {
  if (s.short || s.detailPlacement === "fold") return "sheet";
  return s.widthClass === "compact" ? "sheet" : "pushed";
}

/**
 * Whether the pinned list and the chat's panel can both stand beside the chat. Under 1280 px they
 * can't: opening the panel hides the list, and showing the list closes the panel.
 */
export function listFitsBesidePanel(s: Pick<LayoutState, "width">): boolean {
  return (s.width ?? 0) >= LIST_BESIDE_PANEL_FROM;
}
