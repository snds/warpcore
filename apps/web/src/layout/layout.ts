import type { ViewportFold, ViewportWidth } from "@unicron/ui";

/**
 * Warpcore's own layout rule: which slots show, and how to move between them. How much space there
 * is, and what a device does to a screen, is Unicron's (useViewport, AppFrame). Pure functions only,
 * so the rules are testable without a browser.
 */

export const SLOTS = ["conversation", "canvas", "tasks"] as const;
export type Slot = (typeof SLOTS)[number];

/** The narrowest a slot gets when it shares the screen, in pixels. Two fit an iPad in landscape. */
export const SLOT_MIN_WIDTH = 320;
export const SLOT_MIN_SIZE = `${SLOT_MIN_WIDTH}px`;

/** Pivot, list and two slots, at their narrowest. Under this, the list goes in a sheet. */
export const LIST_PINS_FROM = 1024;

export type LayoutState = {
  width?: number;
  widthClass: ViewportWidth;
  landscape: boolean;
  /** Height is scarce: a phone in landscape, or a folded iPhone Duo. Reading comes before a second slot. */
  short: boolean;
  fold: ViewportFold;
  /** The slot the person last chose to look at. */
  focus: Slot;
  /** Which slot sits beside the conversation. */
  companion: Exclude<Slot, "conversation">;
};

/** A book-pose fold already divides the screen, if each part can hold a slot. */
export function splitsOnFold(s: Pick<LayoutState, "fold">): boolean {
  return s.fold?.kind === "book" && s.fold.sizes.length === 2 && s.fold.sizes.every((size) => size >= SLOT_MIN_WIDTH);
}

function besideConversation(s: LayoutState): Slot[] {
  return s.focus === "conversation" ? ["conversation", s.companion] : ["conversation", s.focus];
}

/** Which slots are on screen, left to right. */
export function visibleSlots(s: LayoutState): Slot[] {
  if (s.widthClass === "ultrawide") return ["conversation", "canvas", "tasks"];
  if (s.short) return [s.focus];
  if (splitsOnFold(s)) return besideConversation(s);
  if (s.widthClass === "wide") return ["conversation", s.companion];
  if (s.widthClass === "expanded" && s.landscape) return besideConversation(s);
  return [s.focus];
}

/**
 * How the person moves between places at this size. `pivot` is a column on the left. `app-nav` is
 * Unicron's AppFrameNav: a capsule along the bottom, or a pill down the side of a short screen. A
 * book-pose fold keeps a toggle in the header, because a column would push the slots off the fold.
 */
export function navigationFor(s: Pick<LayoutState, "widthClass" | "short" | "fold">): "pivot" | "companion-toggle" | "app-nav" {
  if (s.short) return "app-nav";
  if (splitsOnFold(s)) return "companion-toggle";
  return s.widthClass === "compact" ? "app-nav" : "pivot";
}

/** Whether the conversation list can hold a place beside the content, or belongs in a sheet. */
export function listModeFor(s: Pick<LayoutState, "width" | "short" | "fold" | "widthClass">): "pinned" | "sheet" {
  return !s.short && !splitsOnFold(s) && (s.width ?? 0) >= LIST_PINS_FROM ? "pinned" : "sheet";
}

export const SLOT_LABEL: Record<Slot, string> = {
  conversation: "Conversation",
  canvas: "Canvas",
  tasks: "Tasks",
};
