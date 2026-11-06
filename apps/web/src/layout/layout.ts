import type { ViewportDetailPlacement, ViewportWidth } from "@unicron/ui";

/**
 * Warpcore's own layout rule: how to move between places, and where the conversation list goes. How
 * much space there is, what a device does to a screen, and where the conversation panel goes are
 * Unicron's (useViewport, AppFrame, AppFrameDetail). Pure functions only, so the rules are testable
 * without a browser.
 */

/** Pivot, list and two panes, at their narrowest. Under this, the list goes in a sheet. */
export const LIST_PINS_FROM = 1024;

export type LayoutState = {
  width?: number;
  widthClass: ViewportWidth;
  /** Height is scarce: a phone in landscape, or a folded iPhone Duo. */
  short: boolean;
  detailPlacement: ViewportDetailPlacement;
};

/**
 * How the person moves between unrelated places at this size. `pivot` is a column on the left.
 * `app-nav` is Unicron's AppFrameNav: a capsule along the bottom, or a pill down the side of a short
 * screen. `toggle` sits in the header of a book-pose fold, where a column would push things across it.
 */
export function navigationFor(s: Pick<LayoutState, "widthClass" | "short" | "detailPlacement">): "pivot" | "toggle" | "app-nav" {
  if (s.short) return "app-nav";
  if (s.detailPlacement === "fold") return "toggle";
  return s.widthClass === "compact" ? "app-nav" : "pivot";
}

/** Whether the conversation list can hold a place beside the content, or belongs in a sheet. */
export function listModeFor(s: Pick<LayoutState, "width" | "short" | "detailPlacement">): "pinned" | "sheet" {
  return !s.short && s.detailPlacement !== "fold" && (s.width ?? 0) >= LIST_PINS_FROM ? "pinned" : "sheet";
}
