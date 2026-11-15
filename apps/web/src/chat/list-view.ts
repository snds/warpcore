import type { Session } from "@warpcore/contracts";
import { UNTITLED_CHAT } from "./title";

/** How the list is arranged on this device. */
export type ListView = {
  sort: "recent" | "name";
  group: "date" | "project" | "none";
  partition: "all" | "personal" | "work";
  /** A project's name, or `null` for all of them. */
  project: string | null;
  archived: boolean;
};

export type ListSection = { label: string | null; sessions: Session[] };

export const DEFAULT_VIEW: ListView = { sort: "recent", group: "date", partition: "all", project: null, archived: false };

const KEY = "warpcore.listView";
const DAY = 24 * 60 * 60 * 1000;
export const NO_PROJECT = "No project";

export function readView(): ListView {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<ListView> | null;
    return {
      sort: stored?.sort === "name" ? "name" : "recent",
      group: stored?.group === "project" || stored?.group === "none" ? stored.group : "date",
      partition: stored?.partition === "personal" || stored?.partition === "work" ? stored.partition : "all",
      project: typeof stored?.project === "string" ? stored.project : null,
      archived: stored?.archived === true,
    };
  } catch {
    return DEFAULT_VIEW;
  }
}

export function saveView(view: ListView) {
  try {
    localStorage.setItem(KEY, JSON.stringify(view));
  } catch {
    // A private window can refuse storage. It just won't be remembered.
  }
}

/** Filters narrow what's listed, so the list says when one's on. Sort and group only rearrange. */
export const isFiltered = (view: ListView) => view.partition !== "all" || view.project !== null || view.archived;

/** The server sends the newest 100 chats (Warpcore 4.0, capped lists). A list that comes back at it says `100+`. */
export const CHATS_CAP = 100;

/**
 * What's narrowing the list, as the filter line says it: `Archived // Work // Lockdown`. Empty when
 * nothing is. Sort and group only rearrange, so they aren't in it.
 */
export function filterWords(view: ListView): string[] {
  return [view.archived && "Archived", view.partition === "work" ? "Work" : view.partition === "personal" && "Personal", view.project].filter((w): w is string => Boolean(w));
}

/** The filters off, sort and group as they were: what Clear leaves. */
export const cleared = (view: ListView): ListView => ({ ...view, partition: DEFAULT_VIEW.partition, project: DEFAULT_VIEW.project, archived: DEFAULT_VIEW.archived });

/**
 * The person's most recently used projects, newest first, at most `limit`, leaving out `except`
 * (the one already typed): the chips under the Project field (Warpcore U-06).
 */
export function recentProjects(sessions: Session[], { limit = 4, except = "" }: { limit?: number; except?: string } = {}): string[] {
  const seen = new Set<string>();
  for (const s of [...sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
    if (s.projectTag && s.projectTag !== except) seen.add(s.projectTag);
    if (seen.size === limit) break;
  }
  return [...seen];
}

export const projectsIn = (sessions: Session[]) =>
  [...new Set(sessions.flatMap((s) => (s.projectTag ? [s.projectTag] : [])))].sort((a, b) => a.localeCompare(b));

const startOfDay = (time: number) => {
  const day = new Date(time);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
};

/** By the device's own midnight, since that's what "today" means to whoever's reading. */
function dateLabel(updatedAt: string, now: number) {
  const days = Math.round((startOfDay(now) - startOfDay(new Date(updatedAt).getTime())) / DAY);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "This week";
  if (days < 30) return "This month";
  return "Older";
}

const byName = (a: Session, b: Session) => (a.title ?? UNTITLED_CHAT).localeCompare(b.title ?? UNTITLED_CHAT);
const byRecent = (a: Session, b: Session) => b.updatedAt.localeCompare(a.updatedAt);

/** What the list shows, in order. Pinned comes first and isn't grouped, because that's the point of pinning. */
export function arrange(sessions: Session[], view: ListView, now = Date.now()): ListSection[] {
  const shown = sessions
    .filter((s) => view.partition === "all" || s.partition === view.partition)
    .filter((s) => view.project === null || s.projectTag === view.project)
    .sort(view.sort === "name" ? byName : byRecent);

  const pinned = view.archived ? [] : shown.filter((s) => s.pinnedAt);
  const rest = view.archived ? shown : shown.filter((s) => !s.pinnedAt);
  const sections: ListSection[] = pinned.length ? [{ label: "Pinned", sessions: pinned }] : [];

  if (view.group === "none") return rest.length ? [...sections, { label: null, sessions: rest }] : sections;

  const grouped = new Map<string, Session[]>();
  for (const session of rest) {
    const label = view.group === "date" ? dateLabel(session.updatedAt, now) : session.projectTag ?? NO_PROJECT;
    grouped.set(label, [...(grouped.get(label) ?? []), session]);
  }
  const groups = [...grouped].map(([label, list]) => ({ label, sessions: list }));
  // Dates arrive newest first when sorted by recency, but sorting by name mustn't scramble them.
  const order = ["Today", "Yesterday", "This week", "This month", "Older"];
  if (view.group === "date") groups.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
  else groups.sort((a, b) => (a.label === NO_PROJECT ? 1 : b.label === NO_PROJECT ? -1 : a.label.localeCompare(b.label)));
  return [...sections, ...groups];
}
