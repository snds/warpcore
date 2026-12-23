/**
 * A scroll area runs its parent's full width, so its scroll bar stands at the far edge, and what is inside keeps to
 * the page's measure (Sean, 2026-12-22). The page sets the two on a wrapper, and everything drawn in it wears `MEASURE`:
 *
 * - `--page-measure`: how wide the content may be. Unset, it takes the room.
 * - `--page-gutter`: the room at each side of it. Unset, none.
 *
 * `--page-top` is the room above the first thing in a full-height column (`bleed`): it goes inside the scroller, so
 * text scrolls all the way up to the title row.
 */
export const MEASURE = "mx-auto w-full max-w-(--page-measure) px-(--page-gutter)";

/** The room above a full-height column's content: the 32 every other column keeps under the title row. */
export const PAGE_TOP = "[--page-top:--spacing(8)]";
