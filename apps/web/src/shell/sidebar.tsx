import { lazy, Suspense, useMemo, useState } from "react";
import { AppFrameSidebar, AppLockup, Button, Icon, NavItem, NavSection, SidebarFoot, type NavMarkProp } from "@unicron/ui";
import type { Spend } from "@warpcore/contracts";
import { useConversation } from "../chat/conversation-state";
import { usd } from "../chat/provenance";
import { AUTOMATIONS_PATH, CHATS_PATH, DOCS_PATH, SEARCH_PATH, SPEND_PATH, sessionPath, type Route, type Section } from "../chat/route";
import { UNTITLED_CHAT } from "../chat/title";
import { useOpenCreate, CREATE_LABEL, type CreateKind } from "./create";
import { navigate } from "./navigation";
import { nameFrom, projectHref, projectMark, useProjects } from "./projects";

/** How many chats Recents lists before "All chats", and how many projects. */
const RECENT_CHATS = 8;
const PROJECTS_SHOWN = 8;

// Loaded on first use: its dialog parts stay out of the first load.
const NewProjectDialog = lazy(() => import("./new-project").then((m) => ({ default: m.NewProjectDialog })));

const SIDEBAR_KEY = "warpcore.sidebarCollapsed";
const RECENTS_KEY = "warpcore.recentsOpen";

/** Recents open or folded, remembered on this device. Open the first time. */
function useRecentsOpen(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(RECENTS_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const set = (next: boolean) => {
    setOpen(next);
    try {
      localStorage.setItem(RECENTS_KEY, next ? "1" : "0");
    } catch {
      // Not remembered: it opens next time.
    }
  };
  return [open, set];
}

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

export type ShellSidebarProps = {
  route: Route;
  section: Section | null;
  create: CreateKind;
  viewer: string | null | undefined;
  spend: Spend | null;
  online: boolean;
  /** The needs-you count on Home, with its words. */
  waiting?: NavMarkProp;
  /** Something in Settings wants the person: an update is ready. */
  update: boolean;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  openSearch: () => void;
  openSettings: () => void;
};

/**
 * The one left sidebar (TH.2; the IA canvas): New at the top, Search, Home with its needs-you count
 * (Home holds the board, TH.4), Chats and Docs; Projects, most active first, each
 * with its mark, then New project; Recents, the newest chats outside projects, which folds; and the
 * foot with today's spend and Settings. On a Mac the window draws its buttons over the top row.
 * Nothing here on a phone: the frame drops the sidebar there, and the phone keeps its own chrome.
 */
export function ShellSidebar({ route, section, create, viewer, spend, online, waiting, update, collapsed, onCollapsedChange, openSearch, openSettings }: ShellSidebarProps) {
  const { sessions } = useConversation();
  const openCreate = useOpenCreate();
  const projects = useProjects(sessions);
  // Recents is chats outside projects: a project's threads live under the project (TH.2).
  const recent = useMemo(() => sessions.filter((s) => s.kind !== "project_chat" && !s.projectId && !s.archivedAt).slice(0, RECENT_CHATS), [sessions]);
  const [recentsOpen, setRecentsOpen] = useRecentsOpen();
  const [making, setMaking] = useState(false);
  const openChat = route.kind === "session" ? route.id : null;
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
        <NavItem label="Home" icon="home" href="/" current={route.kind === "home" || section === "tasks"} mark={waiting} />
        <NavItem
          label="Chats"
          icon="chat"
          href={CHATS_PATH}
          current={route.kind === "chats"}
          onClick={(event) => {
            event.preventDefault();
            navigate(CHATS_PATH);
          }}
        />
        <NavItem
          label="Automations"
          icon="timer"
          href={AUTOMATIONS_PATH}
          current={route.kind === "automations"}
          onClick={(event) => {
            event.preventDefault();
            navigate(AUTOMATIONS_PATH);
          }}
        />
        <NavItem label="Docs" icon="document" href={DOCS_PATH} current={section === "docs"} />
      </div>
      <NavSection
        title="Projects"
        action={
          <Button variant="ghost" size="icon-sm" aria-label="New project" onClick={() => setMaking(true)}>
            <Icon name="add" />
          </Button>
        }
      >
        {projects.slice(0, PROJECTS_SHOWN).map((p) => (
          <NavItem key={p.id} label={p.name} tile={projectMark(p)} href={projectHref(p, sessions)} current={openProject === p.id} />
        ))}
        <NavItem label="New project" icon="add" onClick={() => setMaking(true)} />
      </NavSection>
      <NavSection title="Recents" open={recentsOpen} onOpenChange={setRecentsOpen}>
        {recent.map((s) => (
          <NavItem key={s.id} label={s.title?.trim() || UNTITLED_CHAT} href={sessionPath(s.id)} current={openChat === s.id} />
        ))}
        <NavItem
          label="All chats"
          href={CHATS_PATH}
          onClick={(event) => {
            event.preventDefault();
            navigate(CHATS_PATH);
          }}
        />
      </NavSection>
      {making && (
        <Suspense fallback={null}>
          <NewProjectDialog onClose={() => setMaking(false)} />
        </Suspense>
      )}
    </AppFrameSidebar>
  );
}
