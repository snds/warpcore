import { Doc, LibraryItem } from "@warpcore/contracts";
import { holds, SESSION, titleOf, type ChatWorld } from "./chat";
import { ago, answer, DAY, HOUR, id, MINUTE, type Area } from "./kit";

/** Docs' part of the stand-in: canvases and notes, the list of every one, and searching it. */

export const DOC = { migration: id(4, 1), rollback: id(4, 2), thresholds: id(4, 3), plan: id(4, 4), reminder: id(4, 5), policy: id(4, 6), fresh: id(4, 7) };

/** A doc, and a line of what's written in it, which is all a search here can match beyond the title. */
export type DocEntry = { doc: Doc; written: string };

const doc = (docId: string, sessionId: string, title: string, kind: "canvas" | "note", updated: number, written: string): DocEntry => ({
  doc: Doc.parse({ id: docId, sessionId, title, kind, createdAt: ago(updated + HOUR), updatedAt: ago(updated) }),
  written,
});

const DOCS = [
  doc(DOC.migration, SESSION.opaque, "OPAQUE login migration", "canvas", 46 * MINUTE, "The vault login sends a password hash to the server."),
  doc(DOC.rollback, SESSION.opaque, "Rollback steps", "note", 55 * MINUTE, "Turn the old route back on, then drop the OPAQUE envelopes table."),
  doc(DOC.thresholds, SESSION.drift, "Drift thresholds", "note", 2 * HOUR, "Two percent of pixels per theme before a baseline counts as moved."),
  doc(DOC.policy, SESSION.audit, "Review policy", "canvas", 30 * HOUR, "A person reviews every diff before it lands."),
  doc(DOC.plan, SESSION.plan, "The plan", "canvas", 3 * DAY, "Server first, then the SDK, then retire the old login."),
  doc(DOC.reminder, SESSION.tides, "A reminder", "note", 12 * DAY, "Check the tide table before the weekend."),
];

export type DocsWorld = { docs: DocEntry[] };

function library(world: DocsWorld & Pick<ChatWorld, "sessions">, q: string | null, kind: string | null) {
  return world.docs
    .filter(({ doc: d }) => !kind || d.kind === kind)
    .filter(({ doc: d, written }) => !q || holds(d.title, q) || holds(written, q))
    .map(({ doc: d, written }) => LibraryItem.parse({ ...d, sessionTitle: titleOf(world.sessions, d.sessionId), snippet: q && !holds(d.title, q) ? written : null }));
}

export const docs: Area<DocsWorld, DocsWorld & Pick<ChatWorld, "sessions">> = {
  world: { docs: DOCS },
  empty: { docs: [] },
  handlers: {
    // New doc: kept for as long as the picture takes.
    "POST /docs": ({ world, body }) => {
      const made = Doc.parse({ ...(body as object), id: DOC.fresh, createdAt: ago(0), updatedAt: ago(0) });
      world.docs.unshift({ doc: made, written: "" });
      return answer(201, { doc: made });
    },
    "PATCH /docs/:id": ({ world, params, body }) => {
      const found = world.docs.find(({ doc: d }) => d.id === params.id)!;
      found.doc = Doc.parse({ ...found.doc, ...(body as object) });
      return { doc: found.doc };
    },
    "GET /docs": ({ world, query }) => ({ items: library(world, query.get("q"), query.get("kind")) }),
    // Pages made in conversations, for the Library and the doc slash menu. This world has none.
    "GET /pages": () => ({ items: [], more: false }),
    // One doc by its id (Warpcore 13), with the Library's row for it; a doc not here is the server's 404.
    "GET /docs/:id": ({ world, params }) => {
      const found = world.docs.find(({ doc: d }) => d.id === params.id);
      return found ? { doc: LibraryItem.parse({ ...found.doc, sessionTitle: titleOf(world.sessions, found.doc.sessionId), snippet: null }) } : answer(404, { error: { code: "not_found", message: "That isn't here any more." } });
    },
    "GET /sessions/:id/docs": ({ world, params }) => ({ docs: world.docs.filter(({ doc: d }) => d.sessionId === params.id).map(({ doc: d }) => d) }),
  },
};
