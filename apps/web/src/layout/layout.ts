/**
 * The one home for Warpcore's layout rules. Breakpoints are tokens: change them here and
 * every screen follows. Pure functions only, so the rules are testable without a browser.
 */

export const SLOTS = ["conversation", "canvas", "tasks"] as const;
export type Slot = (typeof SLOTS)[number];

/** The narrowest a slot gets when it shares the screen. Two fit an iPad in landscape. */
export const SLOT_MIN_SIZE = "320px";

/** Minimum widths in CSS pixels. Order matters: widest first. */
export const BREAKPOINTS = [
  { name: "ultrawide", minWidth: 2560 },
  { name: "desktop", minWidth: 1280 },
  { name: "tablet", minWidth: 768 },
  { name: "phone", minWidth: 0 },
] as const;
export type Breakpoint = (typeof BREAKPOINTS)[number]["name"];

export function breakpointFor(width: number): Breakpoint {
  for (const bp of BREAKPOINTS) if (width >= bp.minWidth) return bp.name;
  return "phone";
}

export type LayoutState = {
  breakpoint: Breakpoint;
  landscape: boolean;
  /** The slot the person last chose to look at. */
  focus: Slot;
  /** On desktop, which slot sits beside the conversation. */
  companion: Exclude<Slot, "conversation">;
};

/** Which slots are on screen, left to right. */
export function visibleSlots(s: LayoutState): Slot[] {
  switch (s.breakpoint) {
    case "ultrawide":
      return ["conversation", "canvas", "tasks"];
    case "desktop":
      return ["conversation", s.companion];
    case "tablet":
      if (!s.landscape) return [s.focus];
      return s.focus === "conversation" ? ["conversation", s.companion] : ["conversation", s.focus];
    case "phone":
      return [s.focus];
  }
}

/** How the person moves between slots at this size. */
export function navigationFor(bp: Breakpoint, landscape: boolean): "none" | "companion-toggle" | "top-switcher" | "bottom-tabs" {
  if (bp === "ultrawide") return "none";
  if (bp === "desktop") return "companion-toggle";
  if (bp === "tablet") return landscape ? "companion-toggle" : "top-switcher";
  return "bottom-tabs";
}

export const SLOT_LABEL: Record<Slot, string> = {
  conversation: "Conversation",
  canvas: "Canvas",
  tasks: "Tasks",
};
