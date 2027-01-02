import type { Session } from "@warpcore/contracts";
import { DOCS_PATH, HELPER_PAGE, PROJECT_SETTINGS_LABEL, INTEGRATION_SAFETY, INTEGRATION_UPDATES, FIND_INTEGRATIONS, PROJECTS_PATH, settingsPath, SETTINGS_PATH_ROOT, TASKS_PATH, taskPath, type Route, type SettingsSection } from "../chat/route";
import type { ItemPlace } from "../settings/integrations/names";
import { UNTITLED_CHAT } from "../chat/title";

export type PlaceTitle = { parent?: { label: string; href?: string }; current: string };

const SETTINGS_LABEL: Record<SettingsSection, string> = { profile: "Profile", models: "Providers", experts: "Experts", integrations: "Integrations", connectors: "Connectors", "past-work": "Past work", general: "General", sync: "Sync", about: "About" };

const INTEGRATION_PAGES: Record<string, string> = { [FIND_INTEGRATIONS]: "Find", [INTEGRATION_UPDATES]: "Updates", [INTEGRATION_SAFETY]: "Safety" };

/**
 * What the title row says for a place (Unicron TitleRow): the place, and the place it sits in when
 * there is one. The open chat goes by its title, under its project when it has one, and a project by its name once it is known. A review goes by its chat's title, or the work's own once that chat is gone. Settings uses the location label, "Settings | Page".
 */
export function placeTitle(route: Route, session: Session | null | undefined, projectName?: string, item?: ItemPlace, inProject?: { label: string; href: string }, work?: string): PlaceTitle {
  switch (route.kind) {
    case "home":
      return { current: "Home" };
    case "new":
      return { current: "New chat" };
    case "session":
      return { parent: inProject, current: session?.id === route.id ? session.title?.trim() || UNTITLED_CHAT : UNTITLED_CHAT };
    case "chats":
      return { current: "Chats" };
    case "projects":
      return { current: "Projects" };
    case "project":
      return { parent: { label: "Projects", href: PROJECTS_PATH }, current: projectName?.trim() || "Project" };
    case "project-settings":
      return route.section ? { parent: { label: "Settings" }, current: PROJECT_SETTINGS_LABEL[route.section] } : { current: "Settings" };
    case "docs":
      return { current: "Library" };
    case "doc":
      return { parent: { label: "Library", href: DOCS_PATH }, current: "Doc" };
    case "tasks":
      return { parent: { label: "Home", href: "/" }, current: "Board" };
    case "task":
      return { parent: { label: "Board", href: TASKS_PATH }, current: "Work" };
    case "task-review":
      return { parent: inProject ?? { label: "Work", href: taskPath(route.id) }, current: work?.trim() || "Changes" };
    case "search":
      return { current: "Search" };
    case "spend":
      return { current: "Spend" };
    case "workspace":
      return { current: "Workspace" };
    case "notifications":
      return { current: "Notifications" };
    case "automations":
      return { current: "Automations" };
    case "notes":
      return { current: "Knowledge" };
    case "settings":
      if (route.section === "connectors" && route.item) return { parent: item?.parent ?? { label: SETTINGS_LABEL.connectors, href: settingsPath("connectors") }, current: item?.name.trim() || "Connector" };
      if (route.section === "models" && route.item === HELPER_PAGE) return { parent: { label: SETTINGS_LABEL.models, href: settingsPath("models") }, current: "Helper" };
      if (route.section === "integrations" && route.item) return { parent: { label: SETTINGS_LABEL.integrations, href: settingsPath("integrations") }, current: INTEGRATION_PAGES[route.item] ?? item?.name.trim() ?? "Integration" };
      return route.section ? { parent: { label: "Settings", href: SETTINGS_PATH_ROOT }, current: SETTINGS_LABEL[route.section] } : { current: "Settings" };
  }
}
