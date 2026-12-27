import { Hono } from "hono";
import type { BrainNote, RecentItem, RecentResponse } from "@warpcore/contracts";
import { noteName } from "@warpcore/contracts/note-links";
import type { AccessVariables } from "./access";
import type { Brains } from "./brain/service";
import type { DocStore } from "./docs/store";
import type { ProjectStore } from "./projects/store";

const SHOWN = 5;
/** The files Warpcore starts a project's context folder with: nobody changed one until it has a second version. */
const STARTERS = new Set(["context.md", "handoff.md"]);
const untouched = (note: BrainNote) => note.projectId !== null && note.version === 1 && STARTERS.has(note.path);

/** `SESSION-STATE.md` and `README.md` say nothing on their own, so the folder they're in goes first. */
const titleOf = (path: string) => (/(^|\/)[^/]+\/(SESSION-STATE|README|SKILL|AGENTS|CLAUDE)\.md$/.test(path) ? path.split("/").at(-2)! : noteName(path));

/**
 * GET /api/recent (Home's "Recently changed"): the person's notes, their open projects' notes and their docs, newest
 * change first. A part that can't be read is left out, and a notes system that doesn't say when a note changed gives
 * none, so Home shows what it has.
 */
export function recentRoutes(docs: Pick<DocStore, "library">, projects: Pick<ProjectStore, "list"> | null, brains: Brains | null) {
  const app = new Hono<{ Variables: AccessVariables }>();
  app.get("/", async (c) => {
    const identity = c.get("identity");
    const open = projects ? (await projects.list(identity.sub)).map((p) => p.id) : [];
    const brain = brains?.for(identity);
    const [made, ...notes] = await Promise.all([
      docs.library(identity.sub).catch(() => []),
      ...(brain ? [null, ...open].map((scope) => brain.notes(scope).catch(() => [])) : []),
    ]);
    const items: RecentItem[] = [
      // An inactive project's docs stay in the Library, and leave Home with it.
      ...made.filter((d) => d.projectId === null || open.includes(d.projectId)).map((d) => ({ title: d.title, projectId: d.projectId, itemId: null, docId: d.id, changedAt: d.updatedAt })),
      ...notes.flat().flatMap((n) => (n.changedAt && !untouched(n) ? [{ title: titleOf(n.path), projectId: n.projectId, itemId: n.itemId, docId: null, changedAt: n.changedAt }] : [])),
    ];
    items.sort((a, b) => Date.parse(b.changedAt) - Date.parse(a.changedAt));
    return c.json<RecentResponse>({ items: items.slice(0, SHOWN) });
  });
  return app;
}
