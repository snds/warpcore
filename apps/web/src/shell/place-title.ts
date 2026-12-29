import type { Session } from "@warpcore/contracts";
import { DOCS_PATH, FIND_INTEGRATIONS, HELPER_PAGE, INTEGRATION_APPROVALS, INTEGRATION_SAFETY, INTEGRATION_UPDATES, PROJECT_SETTINGS_LABEL, PROJECTS_PATH, type Route, SETTINGS_PATH_ROOT, settingsPath, type SettingsSection, taskPath, TASKS_PATH } from "../chat/route";
import type { ItemPlace } from "../settings/integrations/names";
import { UNTITLED_CHAT } from "../chat/title";

export type PlaceTitle = { parent?: { label: string; href?: string }; current: string };

const SETTINGS_LABEL: Record<SettingsSection, string> = { profile: "Profile", models: "Providers", integrations: "Integrations", connectors: "Connectors", "past-work": "Past work", general: "General", about: "About" };

const INTEGRATION_PAGES: Record<string, string> = { [FIND_INTEGRATIONS]: "Find", [INTEGRATION_UPDATES]: "Updates", [INTEGRATION_APPROVALS]: "To approve", [INTEGRATION_SAFETY]: "Safety" };

/**
 * What the title row says for a place (Unicron TitleRow): the place, and the place it sits in when
 * there is one. The open chat goes by its title, and a project by its name once it is known. Settings uses the location label, "Settings | Page".
 */
export function placeTitle(route: Route, session: Session | null | undefined, projectName?: string, item?: ItemPlace): PlaceTitle {
  switch (route.kind) {
    case "home":
      return { current: "Home" };
    case "new":
      return { current: "New chat" };
    case "session":
      return { current: session?.id === route.id ? session.title?.trim() || UNTITLED_CHAT : UNTITLED_CHAT };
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
      return { current: "Board" };
    case "task":
      return { parent: { label: "Board", href: TASKS_PATH }, current: "Work" };
    case "task-review":
      return { parent: { label: "Work", href: taskPath(route.id) }, current: "Changes" };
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
