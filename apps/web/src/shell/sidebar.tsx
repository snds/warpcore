import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { AppFrameSidebar, AppLockup, Button, HoverCardTitle, Icon, NavItem, NavSection, OverflowMenu, SidebarFoot } from "@unicron/ui";
import type { Spend, TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { usd } from "../chat/provenance";
import { AUTOMATIONS_PATH, CHATS_PATH, DOCS_PATH, SEARCH_PATH, sessionPath, settingsPath, type Route, type Section } from "../chat/route";
import { UNTITLED_CHAT } from "../chat/title";
import { Bell } from "../notifications/bell";
import { ageWords } from "./format";
import type { SidebarLeft } from "../limits/sidebar-left";
import type { Place, Places } from "./place-status";
import { useOpenCreate, CREATE_LABEL, type CreateKind } from "./create";
import { navigate } from "./navigation";
import { useProjectActions } from "../projects/project-actions";
import { lastActive, onThisComputer, projectHref, projectMark, projectsChanged, useInactiveProjects, useProjects } from "./projects";
import { displayName, initialsOf, useProfile } from "./profile";

/** How many chats Recents lists before "All chats", and how many projects. */
const RECENT_CHATS = 8;
const PROJECTS_SHOWN = 8;

// Loaded on first use: its dialog parts stay out of the first load.
const NewProjectDialog = lazy(() => import("./new-project").then((m) => ({ default: m.NewProjectDialog })));
const InactiveProjectsDialog = lazy(() => import("../projects/project-mark").then((m) => ({ default: m.InactiveProjectsDialog })));
// What each row is doing comes a moment after the rows do.
const PlacesWatch = lazy(() => import("./places-watch").then((m) => ({ default: m.PlacesWatch })));
const SidebarLeftWatch = lazy(() => import("../limits/sidebar-left").then((m) => ({ default: m.SidebarLeftWatch })));
const FoldedStatus = lazy(() => import("./place-card").then((m) => ({ default: m.FoldedStatus })));
const PlaceCard = lazy(() => import("./place-card").then((m) => ({ default: m.PlaceCard })));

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

/** A row's hover card: the name the row may cut short, and what's going on there with the way to each. */
const card = (title: string, place: Place | undefined, at: string) => (
  <Suspense fallback={<HoverCardTitle>{title}</HoverCardTitle>}>
    <PlaceCard title={title} place={place} quiet={`Active ${ageWords(at)}`} />
  </Suspense>
);

/** A project's dots: with the unread mark the person left on it, unless something new shows already. */
const dotsOf = (place: Place | undefined, markedUnread: boolean) => (markedUnread && !place?.status.some((it) => it.kind === "new") ? [...(place?.status ?? []), { kind: "new" as const, label: "unread" }] : place?.status);

export type ShellSidebarProps = {
  route: Route;
  section: Section | null;
  /** The work whose changes are on screen: its project's row is lit, or its chat's. */
  reviewed?: Pick<TaskView, "projectId" | "sessionId"> | null;
  create: CreateKind;
  viewer: string | null | undefined;
  spend: Spend | null;
  online: boolean;
  /** How many need the person, in words, on Home. */
  waiting?: string;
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
export function ShellSidebar({ route, section, reviewed, create, viewer, spend, online, waiting, update, collapsed, onCollapsedChange, openSearch, openSettings }: ShellSidebarProps) {
  const { sessions, refreshSessions } = useConversation();
  const openCreate = useOpenCreate();
  const projects = useProjects(sessions);
  // Recents is chats outside projects: a project's threads live under the project (TH.2).
  const recent = useMemo(() => sessions.filter((s) => s.kind !== "project_chat" && !s.projectId && !s.archivedAt).slice(0, RECENT_CHATS), [sessions]);
  const [recentsOpen, setRecentsOpen] = useRecentsOpen();
  const [places, setPlaces] = useState<Places | null>(null);
  const here = onThisComputer(viewer);
  const [left, setLeft] = useState<SidebarLeft>({});
  const latest = useMemo(() => lastActive(sessions), [sessions]);
  const [making, setMaking] = useState(false);
  const [showingInactive, setShowingInactive] = useState(false);
  const inactive = useInactiveProjects();
  const openChat = route.kind === "session" ? route.id : (reviewed?.sessionId ?? null);
  const openProject = route.kind === "session" ? sessions.find((s) => s.id === route.id && s.kind === "project_chat")?.projectId : route.kind === "notes" ? route.project : route.kind === "project-settings" ? route.id : null;
  // A thread lights its project too. Only the project's own chat counts as opening it, for the unread mark below.
  const litProject = openProject ?? (route.kind === "session" ? sessions.find((s) => s.id === route.id)?.projectId : reviewed?.projectId);
  // Home holds the board. A review is lit where its work lives instead, when that has a row here.
  const reviewLit = Boolean(reviewed) && (projects.some((p) => p.id === litProject) || recent.some((s) => s.id === openChat));
  const actions = useProjectActions(openProject);

  // Opening a project reads it: a mark the person left clears. A failure only leaves the dot until next time.
  const openedUnread = projects.find((p) => p.id === openProject && p.unread)?.id;
  useEffect(() => {
    if (openedUnread) api.updateProject(openedUnread, { unread: false }).then(projectsChanged, () => undefined);
  }, [openedUnread]);

  const profile = useProfile();
  const name = displayName(profile, viewer);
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
                  : left.status
          }
          account={{
            name,
            initials: initialsOf(name),
            src: profile?.image,
            meta: today,
            meter: left.meter,
            meterTip: left.meterTip,
            // The person's own row, so it opens Profile (Sean, 2026-12-22). Spending is in Settings and ⌘K.
            href: settingsPath("profile"),
            current: route.kind === "settings" && route.section === "profile",
          }}
          secondAction={<Bell />}
          settings={{
            onClick: openSettings,
            current: route.kind === "settings" && route.section !== "profile",
            shortcut: "⌘,",
            indicator: update ? { kind: "unread", said: "update ready" } : undefined,
          }}
        />
      }
    >
      {/* 4px between rows, as in the Projects and Recents sections (Sean, 2026-11-29: the rows touched). */}
      <div className="flex flex-col gap-1">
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
        <NavItem label="Home" icon="home" href="/" current={route.kind === "home" || (section === "tasks" && !reviewLit)} status={waiting ? [{ kind: "needs-you", label: waiting }] : undefined} />
        {/* No Chats row: Recents ends with All chats (page review decision 9). The phone keeps its Chats tab. */}
        <NavItem
          label="Automations"
          icon="timer"
          href={AUTOMATIONS_PATH}
          current={route.kind === "automations"}
          count={places?.automations.count || undefined}
          status={places?.automations.status}
          onClick={(event) => {
            event.preventDefault();
            navigate(AUTOMATIONS_PATH);
          }}
        />
        <NavItem label="Library" icon="book" href={DOCS_PATH} current={section === "docs"} />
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
          <NavItem
            key={p.id}
            label={p.name}
            tile={projectMark(p)}
            href={projectHref(p, sessions)}
            current={litProject === p.id}
            status={dotsOf(places?.projects.get(p.id), Boolean(p.unread))}
            pulls={places?.projects.get(p.id)?.pulls}
            hoverCard={card(p.name, places?.projects.get(p.id), latest.get(p.id) ?? p.updatedAt)}
            action={
              <OverflowMenu label={`More actions for ${p.name}`}>
                {actions.items(p)}
              </OverflowMenu>
            }
          />
        ))}
        <NavItem label="New project" icon="add" onClick={() => setMaking(true)} />
        {inactive.length > 0 && <NavItem label="Inactive projects" icon="archive" onClick={() => setShowingInactive(true)} />}
      </NavSection>
      <NavSection
        title="Recents"
        open={recentsOpen}
        onOpenChange={setRecentsOpen}
        action={
          !recentsOpen && places ? (
            <Suspense fallback={null}>
              <FoldedStatus places={recent.map((s) => places.chats.get(s.id))} />
            </Suspense>
          ) : undefined
        }
      >
        {recent.map((s) => (
          <NavItem
            key={s.id}
            label={s.title?.trim() || UNTITLED_CHAT}
            href={sessionPath(s.id)}
            current={openChat === s.id}
            status={places?.chats.get(s.id)?.status}
            pulls={places?.chats.get(s.id)?.pulls}
            hoverCard={card(s.title?.trim() || UNTITLED_CHAT, places?.chats.get(s.id), s.updatedAt)}
          />
        ))}
        <NavItem
          label="All chats"
          href={CHATS_PATH}
          current={route.kind === "chats"}
          onClick={(event) => {
            event.preventDefault();
            navigate(CHATS_PATH);
          }}
        />
      </NavSection>
      <Suspense fallback={null}>
        <PlacesWatch onAutomations={route.kind === "automations"} tell={setPlaces} />
      </Suspense>
      {here && (
        <Suspense fallback={null}>
          <SidebarLeftWatch tell={setLeft} />
        </Suspense>
      )}
      {actions.layers}
      {showingInactive && (
        <Suspense fallback={null}>
          <InactiveProjectsDialog onClose={() => setShowingInactive(false)} onReactivated={() => void refreshSessions()} />
        </Suspense>
      )}
      {making && (
        <Suspense fallback={null}>
          <NewProjectDialog onClose={() => setMaking(false)} />
        </Suspense>
      )}
    </AppFrameSidebar>
  );
}
