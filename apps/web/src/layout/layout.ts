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
 * `pivot` is a column of unrelated places on the left. `header` is a bar along the top, where a column
 * would take too much width, or push things off a fold. There's only one place until Library (W2) and
 * Tasks (W4) arrive, so nothing floats over the content on a phone until then.
 */
export function navigationFor(s: Pick<LayoutState, "widthClass" | "short" | "detailPlacement">): "pivot" | "header" {
  if (s.short || s.detailPlacement === "fold") return "header";
  return s.widthClass === "compact" ? "header" : "pivot";
}

/** Whether the conversation list can hold a place beside the content, or belongs in a sheet. */
export function listModeFor(s: Pick<LayoutState, "width" | "short" | "detailPlacement">): "pinned" | "sheet" {
  return !s.short && s.detailPlacement !== "fold" && (s.width ?? 0) >= LIST_PINS_FROM ? "pinned" : "sheet";
}
