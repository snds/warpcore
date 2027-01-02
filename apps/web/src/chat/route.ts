/**
 * Every place in the app has an address, so a reload, a link or the back button lands in the same
 * place. This file only reads and writes addresses; `shell/navigation.tsx` is what the app calls.
 */

/** What stands beside a chat, or beside the thread open in its panel: `/c/<id>?beside=page:<seq>.<n>|canvas:<id>|note:<id>|diff:<task>|task:<task>`. */
export type Beside =
  | { kind: "page"; seq: number; n: number }
  | { kind: "canvas" | "note"; id: string }
  | { kind: "diff" | "task"; id: string };

export const SETTINGS_SECTIONS = ["profile", "general", "sync", "past-work", "about", "models", "experts", "integrations", "connectors"] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];
/** Sections whose items have an address of their own. */
const HAS_ITEMS: ReadonlySet<SettingsSection> = new Set(["models", "integrations", "connectors"]);

/** A project's settings sections, in order. */
export const PROJECT_SETTINGS_SECTIONS = ["general", "instructions", "repos", "context", "links", "connectors", "notifications", "factories", "automations", "danger"] as const;
export type ProjectSettingsSection = (typeof PROJECT_SETTINGS_SECTIONS)[number];
export const PROJECT_SETTINGS_LABEL: Record<ProjectSettingsSection, string> = {
  general: "General",
  instructions: "Instructions",
  repos: "Repos and folders",
  context: "Context",
  links: "Linked projects",
  connectors: "Connectors",
  notifications: "Notifications",
  factories: "Factories",
  automations: "Automations",
  danger: "Danger zone",
};

export type Route =
  /** The bare address: Home (TH.4), the greeting, the board of every task and the box to start a chat. */
  /** `review`: a chat's changes, or another of its files, open large over Home with the chat beside them. */
  | { kind: "home"; review?: { thread: string; beside: Beside } }
  | { kind: "new" }
  /** `thread`: one of a project's threads, open in the panel of the project's own chat (`/c/<project chat>?thread=<id>`). `beside` is then that thread's. */
  | { kind: "session"; id: string; beside: Beside | null; thread?: string }
  /** The chat list as a screen of its own, where it has no column. */
  | { kind: "chats" }
  /** Every project, as a screen of its own: the phone's Projects tab. */
  | { kind: "projects" }
  /** One project on a phone (Warpcore canvas, Phone: project tabs): its threads, with the project's own tabs. */
  | { kind: "project"; id: string; view: ProjectView }
  /** One project's settings (coverage canvas, decision 5): a page with its own sections, `/projects/<id>/settings/<section>`. */
  | { kind: "project-settings"; id: string; section: ProjectSettingsSection | null }
  | { kind: "docs" }
  | { kind: "doc"; id: string; chat: string | null }
  | { kind: "tasks" }
  | { kind: "task"; id: string }
  | { kind: "task-review"; id: string }
  | { kind: "search"; q: string; in: string | null }
  | { kind: "spend" }
  /** Synapse tray design G13: Synapse's glance at the workspace, when both apps are here. */
  | { kind: "workspace" }
  /** The notifications tray as a screen: a phone's, and where a push lands. */
  | { kind: "notifications" }
  /** TH.6: the small jobs that run on a schedule. */
  | { kind: "automations" }
  /** T2.7: what a project knows (`project` an id) or what the person's own workspace holds (`me`); `item` and `lines` open a cited stretch. */
  | { kind: "notes"; project: string; item: string | null; lines: { from: number; to: number } | null; at?: string }
  /** `item` is the one provider or integration that is open, or a page of Integrations (`FIND_INTEGRATIONS`). */
  | { kind: "settings"; section: SettingsSection | null; item: string | null };

export type Section = "chat" | "docs" | "tasks";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const SESSION_PATH = new RegExp(`^/c/(${UUID})$`, "i");
const PROJECT_PATH = new RegExp(`^/projects/(${UUID})$`, "i");
const PROJECT_SETTINGS_PATH = new RegExp(`^/projects/(${UUID})/settings(?:/([a-z]+))?$`, "i");
const DOC_PATH = new RegExp(`^/docs/(${UUID})$`, "i");
const TASK_PATH = new RegExp(`^/tasks/(${UUID})(/review)?$`, "i");
const SETTINGS_PATH = /^\/settings(?:\/([a-z-]+)(?:\/([^/]+))?)?$/;
const AN_ID = new RegExp(`^${UUID}$`, "i");

function besideFrom(value: string | null): Beside | null {
  if (!value) return null;
  const at = value.indexOf(":");
  const kind = value.slice(0, at);
  const rest = value.slice(at + 1);
  if (kind === "page") {
    const page = /^(\d+)\.(\d+)$/.exec(rest);
    return page ? { kind, seq: Number(page[1]), n: Number(page[2]) } : null;
  }
  if ((kind === "canvas" || kind === "note" || kind === "diff" || kind === "task") && AN_ID.test(rest)) return { kind, id: rest.toLowerCase() };
  return null;
}

/** `openBeside`'s id for a kind, as an address part. A page's is `<seq>.<n>`. */
export function besideFor(kind: Beside["kind"], id: string): Beside | null {
  if (kind === "page") {
    const at = /^(\d+)\.(\d+)$/.exec(id);
    return at && Number(at[2]) > 0 ? { kind, seq: Number(at[1]), n: Number(at[2]) } : null;
  }
  return { kind, id };
}

const besideText = (beside: Beside) => (beside.kind === "page" ? `page:${beside.seq}.${beside.n}` : `${beside.kind}:${beside.id}`);

/** The place an address names. One it doesn't know is the bare address, as it always was. */
export function routeFor(pathname: string, search = ""): Route {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
  const query = new URLSearchParams(search);
  const session = SESSION_PATH.exec(path);
  if (session) {
    const thread = query.get("thread");
    return { kind: "session", id: session[1]!.toLowerCase(), beside: besideFrom(query.get("beside")), ...(thread && AN_ID.test(thread) && { thread: thread.toLowerCase() }) };
  }
  if (path === "/new") return { kind: "new" };
  if (path === "/chats") return { kind: "chats" };
  if (path === PROJECTS_PATH) return { kind: "projects" };
  const project = PROJECT_PATH.exec(path);
  if (project) return { kind: "project", id: project[1]!.toLowerCase(), view: query.get("view") === "context" ? "context" : "threads" };
  const projectSettings = PROJECT_SETTINGS_PATH.exec(path);
  if (projectSettings) return { kind: "project-settings", id: projectSettings[1]!.toLowerCase(), section: PROJECT_SETTINGS_SECTIONS.find((s) => s === projectSettings[2]) ?? null };
  if (path === "/docs") return { kind: "docs" };
  const doc = DOC_PATH.exec(path);
  if (doc) {
    const chat = query.get("chat");
    return { kind: "doc", id: doc[1]!.toLowerCase(), chat: chat && AN_ID.test(chat) ? chat.toLowerCase() : null };
  }
  if (path === "/tasks") return { kind: "tasks" };
  // Work is asked for in a chat now (Sean, 2026-12-26); an old link to the form starts one.
  const task = TASK_PATH.exec(path);
  if (task) return { kind: task[2] ? "task-review" : "task", id: task[1]!.toLowerCase() };
  if (path === "/search") return { kind: "search", q: query.get("q") ?? "", in: query.get("in") };
  if (path === "/spend") return { kind: "spend" };
  if (path === WORKSPACE_PATH) return { kind: "workspace" };
  if (path === NOTIFICATIONS_PATH) return { kind: "notifications" };
  if (path === AUTOMATIONS_PATH) return { kind: "automations" };
  if (path === NOTES_PATH) {
    const project = query.get("project");
    const item = query.get("item");
    const at = query.get("at");
    const lines = /^(\d{1,6})-(\d{1,6})$/.exec(query.get("lines") ?? "");
    return {
      kind: "notes",
      project: project && AN_ID.test(project) ? project.toLowerCase() : "me",
      item: item && /^[A-Za-z0-9:_-]{1,200}$/.test(item) ? item : null,
      lines: lines && Number(lines[1]) >= 1 && Number(lines[2]) >= Number(lines[1]) ? { from: Number(lines[1]), to: Number(lines[2]) } : null,
      ...(item && at && at.length <= 200 && { at }),
    };
  }
  const settings = SETTINGS_PATH.exec(path);
  if (settings) {
    const section = SETTINGS_SECTIONS.find((s) => s === settings[1]) ?? null;
    return { kind: "settings", section, item: section && HAS_ITEMS.has(section) && settings[2] ? decodeURIComponent(settings[2]) : null };
  }
  if (path === "/") {
    const thread = query.get("thread");
    const beside = besideFrom(query.get("beside"));
    if (thread && AN_ID.test(thread) && beside) return { kind: "home", review: { thread: thread.toLowerCase(), beside } };
  }
  return { kind: "home" };
}

export const NEW_PATH = "/new";
export const CHATS_PATH = "/chats";
export const PROJECTS_PATH = "/projects";
/** A phone project page's two views beside its chat (coverage canvas, decision 2). */
export type ProjectView = "threads" | "context";
/** One project's page on a phone: `/projects/<id>`, its Context at `?view=context`. */
export const projectPath = (id: string, view: ProjectView = "threads") => `${PROJECTS_PATH}/${id}${view === "context" ? "?view=context" : ""}`;
/** A project's settings, open at one section when given. */
export const projectSettingsPath = (id: string, section?: ProjectSettingsSection | null) => `${PROJECTS_PATH}/${id}/settings${section ? `/${section}` : ""}`;
export const DOCS_PATH = "/docs";
export const TASKS_PATH = "/tasks";
export const SEARCH_PATH = "/search";
export const SPEND_PATH = "/spend";
export const WORKSPACE_PATH = "/workspace";
export const NOTIFICATIONS_PATH = "/notifications";
export const AUTOMATIONS_PATH = "/automations";
export const NOTES_PATH = "/notes";
/**
 * T2.7: a project's notes, or the person's own (`me`), opened at an item's cited lines when given. `at` is the place a
 * `[[link]]` points to inside it: a heading's words, or `^` and a marked block's id.
 */
export function notesPath(project: string, at?: { item: string; lines?: { from: number; to: number } | null; at?: string | null }): string {
  const query = new URLSearchParams();
  if (project !== "me") query.set("project", project);
  if (at) query.set("item", at.item);
  if (at?.lines) query.set("lines", `${at.lines.from}-${at.lines.to}`);
  if (at?.at) query.set("at", at.at);
  const text = query.toString();
  return `${NOTES_PATH}${text ? `?${text}` : ""}`;
}
export const SETTINGS_PATH_ROOT = "/settings";
export const sessionPath = (id: string, beside?: Beside | null, thread?: string | null) => {
  const query = [thread && `thread=${thread}`, beside && `beside=${besideText(beside)}`].filter(Boolean).join("&");
  return `/c/${id}${query ? `?${query}` : ""}`;
};
/** A chat's changes, or another of its files, large over Home. */
export const homeReviewPath = (thread: string, beside: Beside) => `/?thread=${thread}&beside=${besideText(beside)}`;
/** Another of a thread's files, in the large view it's open in: over its project's chat, or over Home. Null anywhere else. */
export function largePath(route: Route, thread: string, beside: Beside): string | null {
  if (route.kind === "session") return sessionPath(route.id, beside, route.thread);
  return route.kind === "home" && route.review?.thread === thread ? homeReviewPath(thread, beside) : null;
}
/** A doc's address. `chat` only for an address that already had one: links the app makes carry none (Warpcore 13). */
export const docPath = (id: string, chat?: string | null) => `/docs/${id}${chat ? `?chat=${chat}` : ""}`;
export const taskPath = (id: string) => `/tasks/${id}`;
export const taskReviewPath = (id: string) => `/tasks/${id}/review`;
export const settingsPath = (section?: SettingsSection | null, item?: string | null) =>
  `/settings${section ? `/${section}` : ""}${section && HAS_ITEMS.has(section) && item ? `/${encodeURIComponent(item)}` : ""}`;

/** Pages of Integrations that aren't one integration. An integration's id never has a `~`. */
export const FIND_INTEGRATIONS = "~find";
export const INTEGRATION_UPDATES = "~updates";
export const INTEGRATION_SAFETY = "~safety";

/** The helper's own page, under Providers. No provider's id has a `~`. */
export const HELPER_PAGE = "~helper";

/** The address of a place: what `routeFor` reads back. */
export function pathFor(route: Route): string {
  switch (route.kind) {
    case "home":
      return route.review ? homeReviewPath(route.review.thread, route.review.beside) : "/";
    case "new":
      return NEW_PATH;
    case "session":
      return sessionPath(route.id, route.beside, route.thread);
    case "chats":
      return CHATS_PATH;
    case "projects":
      return PROJECTS_PATH;
    case "project":
      return projectPath(route.id, route.view);
    case "project-settings":
      return projectSettingsPath(route.id, route.section);
    case "docs":
      return DOCS_PATH;
    case "doc":
      return docPath(route.id, route.chat);
    case "tasks":
      return TASKS_PATH;
    case "task":
      return taskPath(route.id);
    case "task-review":
      return taskReviewPath(route.id);
    case "search": {
      const query = new URLSearchParams();
      if (route.q) query.set("q", route.q);
      if (route.in) query.set("in", route.in);
      const text = query.toString();
      return `${SEARCH_PATH}${text ? `?${text}` : ""}`;
    }
    case "spend":
      return SPEND_PATH;
    case "workspace":
      return WORKSPACE_PATH;
    case "notifications":
      return NOTIFICATIONS_PATH;
    case "automations":
      return AUTOMATIONS_PATH;
    case "notes":
      return notesPath(route.project, route.item ? { item: route.item, lines: route.lines, at: route.at } : undefined);
    case "settings":
      return settingsPath(route.section, route.item);
  }
}

/** Which of the three sections a place is under. Search, Spend and Settings are under none. */
export function sectionOf(route: Route): Section | null {
  switch (route.kind) {
    case "home":
    case "new":
    case "session":
    case "chats":
      return "chat";
    case "docs":
    case "doc":
      return "docs";
    case "tasks":
    case "task":
    case "task-review":
      return "tasks";
    default:
      return null;
  }
}

/** The chat is on screen: the open one, the thread open in its panel, or the one over Home with its changes. */
export const showsChat = (route: Route, id: string | null) =>
  id !== null && ((route.kind === "session" && (route.id === id || route.thread === id)) || (route.kind === "home" && route.review?.thread === id));

/** A chat is, or is about to be, what's on screen. */
export const isChatRoute = (route: Route) => route.kind === "home" || route.kind === "new" || route.kind === "session";

/**
 * Where an address from before the sections had addresses goes now, or null when it's a current
 * one. `/library` became Docs; Settings was a sheet opened by `?settings=providers&signin=…`; its
 * Updates section is About.
 */
export function redirectFor(pathname: string, search = ""): string | null {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
  const query = new URLSearchParams(search);
  if (path === "/library") return DOCS_PATH;
  // New task went away (2026-12-26): work is asked for in a chat.
  if (path === "/tasks/new") return NEW_PATH;
  if (path === "/settings/appearance") return settingsPath("general");
  // Tasks went away (Sean, 2026-12-28); what it held, download sources, is in Connectors.
  if (path === "/settings/tasks") return settingsPath("connectors");
  if (path === "/settings/imports") return settingsPath("past-work");
  if (path === "/settings/updates") return settingsPath("about");
  if (path === "/settings/providers") return settingsPath("models");
  if (path === "/settings/spend") return SPEND_PATH;
  const settings = query.get("settings");
  if (settings === "providers") {
    const outcome = query.get("signin");
    return `${settingsPath("models")}${outcome ? `?signin=${encodeURIComponent(outcome)}` : ""}`;
  }
  if (settings === "spend") return SPEND_PATH;
  return null;
}

const CHANGE = "warpcore:route";
const here = () => `${window.location.pathname}${window.location.search}`;

/**
 * Changes the address, and tells whoever reads it. Only when it would change, so opening what's
 * already open doesn't add a step to go back through.
 */
export function goTo(path: string, how: "push" | "replace", from?: string) {
  if (here() === path) return;
  // Each pushed screen counts one more, so a back button knows whether there's a screen of this app behind it.
  if (how === "push") window.history.pushState({ pushed: pushedScreens() + 1, prev: here(), ...(from && { from }) }, "", path);
  else window.history.replaceState(window.history.state, "", path);
  window.dispatchEvent(new Event(CHANGE));
}

/** The place this screen was opened from, by name, when the link that opened it said so. Kept with the screen, so a reload keeps it. */
export function cameFrom(): string | null {
  const state: unknown = window.history.state;
  return typeof state === "object" && state !== null && "from" in state && typeof state.from === "string" ? state.from : null;
}

/** The address of the screen right behind this one, when this app went from it to here. */
export function screenBehind(): string | null {
  const state: unknown = window.history.state;
  return typeof state === "object" && state !== null && "prev" in state && typeof state.prev === "string" ? state.prev : null;
}

/** How many of this app's screens are behind this one, for Back to pop. None after a fresh load or a pasted link. */
export function pushedScreens(): number {
  const state: unknown = window.history.state;
  const pushed = typeof state === "object" && state !== null && "pushed" in state ? state.pushed : 0;
  return typeof pushed === "number" ? pushed : 0;
}

/** Hears every change of address: the app's own, and the back and forward buttons. */
export function onRouteChange(listener: () => void): () => void {
  window.addEventListener(CHANGE, listener);
  window.addEventListener("popstate", listener);
  return () => {
    window.removeEventListener(CHANGE, listener);
    window.removeEventListener("popstate", listener);
  };
}

/** The address right now, as one string: what a store compares to know it moved. */
export const currentAddress = here;
export const currentRoute = () => routeFor(window.location.pathname, window.location.search);

let lastChat: string | null = null;

/**
 * The chat last open, for the Chat tab (Warpcore 3): like a tab bar on iOS or Android, it goes back to where
 * you were in that section. A new chat is `/new`; before any chat has been open, the bare address, which
 * opens the newest. Called on every change of address (shell/navigation.tsx).
 */
export function noteLastChat(route: Route) {
  if (route.kind === "session") lastChat = sessionPath(route.id);
  else if (route.kind === "new") lastChat = NEW_PATH;
}

/** Where the Chat tab goes: the chat last open, else the newest (the bare address). */
export const chatTabPath = () => lastChat ?? "/";

/** A chat that was archived or deleted is no longer where the Chat tab goes back to. */
export function forgetLastChat(id: string) {
  if (lastChat === sessionPath(id)) lastChat = null;
}

/** For tests: no chat has been open yet. */
export function resetLastChat() {
  lastChat = null;
}
