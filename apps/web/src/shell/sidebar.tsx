import { useEffect, useMemo, useState } from "react";
import { AppFrameSidebar, AppLockup, NavItem, NavSection, SidebarFoot, type NavMarkProp } from "@unicron/ui";
import { ProjectsResponse, type Project, type Session, type Spend } from "@warpcore/contracts";
import { useConversation } from "../chat/conversation-state";
import { usd } from "../chat/provenance";
import { CHATS_PATH, DOCS_PATH, SEARCH_PATH, SPEND_PATH, TASKS_PATH, notesPath, sessionPath, type Route, type Section } from "../chat/route";
import { UNTITLED_CHAT } from "../chat/title";
import { useOpenCreate, CREATE_LABEL, type CreateKind } from "./create";
import { navigate } from "./navigation";

/** How many conversations the sidebar lists before "All conversations", and how many projects. */
const RECENT_CHATS = 6;
const PROJECTS_SHOWN = 5;

const SIDEBAR_KEY = "warpcore.sidebarCollapsed";

/** The sidebar hidden by choice (⌘\ or Hide sidebar), remembered on this device. */
export function useSidebarCollapsed(): [boolean, (collapsed: boolean) => void] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === "1";
    } catch {
      return false;
    }
  });
  const set = (next: boolean) => {
    setCollapsed(next);
    try {
      localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
    } catch {
      // Not remembered: it opens shown next time.
    }
  };
  return [collapsed, set];
}

/**
 * The person's projects, most active first: the newest conversation in each, then the newest
 * project. Archived ones and the one that holds unsorted tasks are left out. A failed read lists
 * none: the sidebar never shows an error of its own.
 */
function useProjects(sessions: Session[]): Project[] {
  const [projects, setProjects] = useState<Project[]>([]);
  useEffect(() => {
    let live = true;
    fetch("/api/projects", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        const parsed = ProjectsResponse.safeParse(body);
        if (live && parsed.success) setProjects(parsed.data.projects.filter((p) => !p.archived && !p.unsorted));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return useMemo(() => {
    const latest = new Map<string, string>();
    for (const s of sessions) {
      if (!s.projectId) continue;
      const seen = latest.get(s.projectId);
      if (!seen || s.updatedAt > seen) latest.set(s.projectId, s.updatedAt);
    }
    const active = (p: Project) => latest.get(p.id) ?? p.updatedAt;
    return [...projects].sort((a, b) => active(b).localeCompare(active(a)));
  }, [projects, sessions]);
}

/** "sean@example.com" → "Sean": the part before the @, its first letter capital. */
function nameFrom(viewer: string | null | undefined): string {
  const local = viewer?.split("@")[0]?.split(/[._-]/)[0] ?? "";
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : "You";
}

export type ShellSidebarProps = {
  route: Route;
  section: Section | null;
  create: CreateKind;
  viewer: string | null | undefined;
  spend: Spend | null;
  online: boolean;
  /** The needs-you count on Tasks, with its words. */
  waiting?: NavMarkProp;
  /** Something in Settings wants the person: an update is ready. */
  update: boolean;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  openSearch: () => void;
  openSettings: () => void;
};

/**
 * The one left sidebar (T1.11; Warpcore canvas, Home and Project): New at the top, Search, Tasks
 * with its needs-you count and Docs; Projects, most active first; the newest Conversations; and the
 * foot with today's spend and Settings. On a Mac the window draws its buttons over the top row.
 * Nothing here on a phone: the frame drops the sidebar there, and the phone keeps its own chrome.
 */
export function ShellSidebar({ route, section, create, viewer, spend, online, waiting, update, collapsed, onCollapsedChange, openSearch, openSettings }: ShellSidebarProps) {
  const { sessions } = useConversation();
  const openCreate = useOpenCreate();
  const projects = useProjects(sessions);
  const recent = useMemo(() => sessions.filter((s) => s.kind !== "project_chat" && !s.archivedAt).slice(0, RECENT_CHATS), [sessions]);
  const openChat = route.kind === "session" ? route.id : null;
  // A project opens on its own chat until the project page lands (T1.12); one with no chat yet, on what it knows.
  const projectHref = (p: Project) => {
    const chat = sessions.find((s) => s.kind === "project_chat" && s.projectId === p.id);
    return chat ? sessionPath(chat.id) : notesPath(p.id);
  };
  const openProject = route.kind === "session" ? sessions.find((s) => s.id === route.id && s.kind === "project_chat")?.projectId : route.kind === "notes" ? route.project : null;

  const name = nameFrom(viewer);
  const today = spend ? `${usd(spend.todayUsd)} today` : undefined;
  const paused = spend?.state === "paused";

  return (
    <AppFrameSidebar
      flush
      label="Places"
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
      lockup={<AppLockup name="Warpcore" />}
      action={{ label: CREATE_LABEL[create], icon: create === "chat" ? "edit" : "add", onClick: () => openCreate(create) }}
      footer={
        <SidebarFoot
          status={
            !online
              ? { icon: "cloud--offline", text: "Offline" }
              : paused
                ? { icon: "warning--alt", text: "Paid models paused" }
                : spend?.warning
                  ? { icon: "warning--alt", text: `Near today's cap of ${usd(spend.capUsd)}` }
                  : undefined
          }
          account={{
            name,
            initials: name.charAt(0),
            meta: today,
            // Named by what it shows (axe: label in name); the title row says Spend once it's open.
            href: SPEND_PATH,
            current: route.kind === "spend",
          }}
          settings={{
            onClick: openSettings,
            current: route.kind === "settings",
            shortcut: "⌘,",
            indicator: update ? { kind: "unread", said: "update ready" } : undefined,
          }}
        />
      }
    >
      <div className="flex flex-col">
        <NavItem
          label="Search"
          icon="search"
          href={SEARCH_PATH}
          current={route.kind === "search"}
          mark={{ keys: "/" }}
          onClick={(event) => {
            event.preventDefault();
            openSearch();
          }}
        />
        <NavItem label="Tasks" icon="task" href={TASKS_PATH} current={section === "tasks"} mark={waiting} />
        <NavItem label="Docs" icon="document" href={DOCS_PATH} current={section === "docs"} />
      </div>
      {projects.length > 0 && (
        <NavSection title="Projects">
          {projects.slice(0, PROJECTS_SHOWN).map((p) => (
            <NavItem key={p.id} label={p.name} icon="folder" href={projectHref(p)} current={openProject === p.id} />
          ))}
        </NavSection>
      )}
      <NavSection title="Conversations">
        {recent.map((s) => (
          <NavItem key={s.id} label={s.title?.trim() || UNTITLED_CHAT} href={sessionPath(s.id)} current={openChat === s.id} />
        ))}
        <NavItem
          label="All conversations"
          href={CHATS_PATH}
          current={route.kind === "chats"}
          onClick={(event) => {
            event.preventDefault();
            navigate(CHATS_PATH);
          }}
        />
      </NavSection>
    </AppFrameSidebar>
  );
}
