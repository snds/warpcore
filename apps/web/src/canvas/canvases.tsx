import type { DocKind } from "@warpcore/contracts";

/** What each kind of doc is called, in the places that make or list one. */
export const DOC_WORDS: Record<DocKind, { one: string; title: string; heading: string; add: string; empty: string }> = {
  canvas: { one: "canvas", title: "Untitled canvas", heading: "Canvases", add: "New canvas", empty: "Shared work, for you and models to edit together." },
  note: { one: "note", title: "Untitled note", heading: "Notes", add: "New note", empty: "Yours, for keeping track. A model sees one only if you add it to a message." },
};
