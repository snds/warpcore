import type { Session } from "@warpcore/contracts";
import { docPath, sessionPath, taskPath, type Route } from "../chat/route";
import { UNTITLED } from "../chat/title";
import type { Search } from "./use-search";
import { holdsWords, type HitKind, type Intent } from "./words";

/**
 * Where Search was opened (decision 10): it starts there, as a chip you can remove to look
 * everywhere. A project, the Library, Chats or Tasks; anywhere else, everywhere.
 */
export type SearchScope = { kind: "project"; id: string; name: string } | { kind: "docs" } | { kind: "chats" } | { kind: "tasks" };

export const scopeLabel = (scope: SearchScope) =>
  scope.kind === "project" ? scope.name : scope.kind === "docs" ? "Library" : scope.kind === "chats" ? "Chats" : "Tasks";

/** The place a route is in, for Search to start there. A chat in a project is in that project. */
export function scopeFor(route: Route, session: Session | null | undefined, projectName: (id: string) => string | undefined): SearchScope | null {
  const project = (id: string | null | undefined): SearchScope | null => {
    const name = id ? projectName(id) : undefined;
    return id && name ? { kind: "project", id, name } : null;
  };
  switch (route.kind) {
    case "project":
    case "project-settings":
      return project(route.id);
    case "session":
      return session?.id === route.id ? project(session.projectId) : null;
    case "docs":
    case "doc":
      return { kind: "docs" };
    case "chats":
      return { kind: "chats" };
    case "tasks":
    case "task":
    case "task-review":
      return { kind: "tasks" };
    default:
      return null;
  }
}

/** One result, whatever kind it is, so the layer can rank and group them together. */
export type Hit = { key: string; kind: HitKind; title: string; href: string; projectId: string | null; at: string; snippet: string | null };

export const KIND_WORD: Record<HitKind, string> = { chat: "Chat", task: "Task", canvas: "Canvas", note: "Note" };

/** Every result the search holds so far, in one list. */
export function hitsOf(search: Search): Hit[] {
  const hits: Hit[] = [];
  if (search.chats.state === "done")
    for (const r of search.chats.items) hits.push({ key: `chat ${r.session.id}`, kind: "chat", title: r.session.title ?? UNTITLED, href: sessionPath(r.session.id), projectId: r.session.projectId, at: r.session.updatedAt, snippet: r.snippet });
  if (search.tasks.state === "done") for (const t of search.tasks.items) hits.push({ key: `task ${t.id}`, kind: "task", title: t.title, href: taskPath(t.id), projectId: t.projectId, at: t.updatedAt, snippet: null });
  for (const found of [search.canvases, search.notes])
    if (found.state === "done") for (const d of found.items) hits.push({ key: `doc ${d.id}`, kind: d.kind, title: d.title, href: docPath(d.id), projectId: d.projectId, at: d.updatedAt, snippet: d.snippet });
  return hits;
}

export const inScope = (scope: SearchScope | null, hit: Hit) =>
  !scope ||
  (scope.kind === "project" ? hit.projectId === scope.id : scope.kind === "docs" ? hit.kind === "canvas" || hit.kind === "note" : scope.kind === "chats" ? hit.kind === "chat" : hit.kind === "task");

/** The hits that fit what the words say they look for: its kind and its time. */
export function fitting(hits: Hit[], intents: Intent[]): Hit[] {
  return hits.filter((hit) =>
    intents.every((i) => {
      if (i.kind === "kind") return i.kinds.includes(hit.kind);
      const at = Date.parse(hit.at);
      return at >= i.from && at < i.to;
    }),
  );
}

/** Best first: a title that holds every word before one that matched inside, then the newest. */
export function ranked(hits: Hit[], words: readonly string[]): Hit[] {
  const score = (hit: Hit) => (holdsWords(hit.title, words) ? 1 : 0);
  return [...hits].sort((a, b) => score(b) - score(a) || Date.parse(b.at) - Date.parse(a.at));
}

/** What a new chat starts with, to ask about what Search found: the words and the results, as links. */
export function askDraft(text: string, hits: Hit[]): string {
  const lines = hits.slice(0, 8).map((hit) => `- ${KIND_WORD[hit.kind]}: [${hit.title}](${hit.href})`);
  return lines.length > 0 ? `About "${text.trim()}". What I found:\n${lines.join("\n")}\n\n` : `About "${text.trim()}": `;
}
