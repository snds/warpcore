import type { Route } from "./route";

/**
 * One example of every place the app has an address for, keyed by kind. The type makes it exhaustive:
 * a new kind of Route fails the typecheck until it gets an example here. The design harness reads the
 * addresses these make (e2e/harness-crawl.e2e.ts, `pnpm measure`) and checks the sitemap against them (IA-18).
 */
const ID = "00000000-0000-4000-8000-000000000000";

export const ROUTE_SAMPLES: { [K in Route["kind"]]: Extract<Route, { kind: K }> } = {
  home: { kind: "home" },
  new: { kind: "new" },
  session: { kind: "session", id: ID, beside: null },
  chats: { kind: "chats" },
  projects: { kind: "projects" },
  project: { kind: "project", id: ID, view: "threads" },
  "project-settings": { kind: "project-settings", id: ID, section: null },
  docs: { kind: "docs" },
  doc: { kind: "doc", id: ID, chat: null },
  tasks: { kind: "tasks" },
  "task-new": { kind: "task-new" },
  task: { kind: "task", id: ID },
  "task-review": { kind: "task-review", id: ID },
  search: { kind: "search", q: "", in: null },
  spend: { kind: "spend" },
  workspace: { kind: "workspace" },
  notifications: { kind: "notifications" },
  automations: { kind: "automations" },
  notes: { kind: "notes", project: "me", item: null, lines: null },
  settings: { kind: "settings", section: null, provider: null },
};

/** The address shape of a place: ids become `:id`, the query is dropped. */
export function routeShape(path: string): string {
  return path.split("?")[0]!.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":id");
}

/**
 * Places that open as a layer over another place on a laptop, by the layer's name. `/tasks/new` is the
 * Board with New task over it, and `/notifications` is the bell's popover; the address only stays on a phone. The crawl counts the layer opening as
 * reaching the place.
 */
export const LAYERS: Partial<Record<Route["kind"], string>> = { "task-new": "New task", notifications: "Notifications" };
