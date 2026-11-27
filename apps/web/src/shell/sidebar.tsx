import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { AdaptiveMenuItem, AdaptiveMenuSeparator, AppFrameSidebar, AppLockup, Button, HoverCardTitle, Icon, NavItem, NavSection, OverflowMenu, SidebarFoot, type NavMarkProp } from "@unicron/ui";
import type { Project, Session, Spend } from "@warpcore/contracts";
import { api } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { usd } from "../chat/provenance";
import { AUTOMATIONS_PATH, CHATS_PATH, DOCS_PATH, projectSettingsPath, SEARCH_PATH, SPEND_PATH, sessionPath, type Route, type Section } from "../chat/route";
import { UNTITLED_CHAT } from "../chat/title";
import { useNeedsYou } from "../tasks/tasks-state";
import { ageWords, counted, meta } from "./format";
import { useRunningTasks } from "./running";
import { useOpenCreate, CREATE_LABEL, type CreateKind } from "./create";
import { navigate } from "./navigation";
import { useToast, useUndoToast } from "./toasts";
import { lastActive, nameFrom, projectHref, projectMark, projectsChanged, useInactiveProjects, useProjects } from "./projects";

/** How many chats Recents lists before "All chats", and how many projects. */
const RECENT_CHATS = 8;
const PROJECTS_SHOWN = 8;

// Loaded on first use: its dialog parts stay out of the first load.
const NewProjectDialog = lazy(() => import("./new-project").then((m) => ({ default: m.NewProjectDialog })));
const ProjectMarkDialog = lazy(() => import("../projects/project-mark").then((m) => ({ default: m.ProjectMarkDialog })));
const RenameProjectDialog = lazy(() => import("../projects/project-mark").then((m) => ({ default: m.RenameProjectDialog })));
const InactiveProjectsDialog = lazy(() => import("../projects/project-mark").then((m) => ({ default: m.InactiveProjectsDialog })));
const DeleteProjectQuestion = lazy(() => import("../projects/project-mark").then((m) => ({ default: m.DeleteProjectQuestion })));

/** A project row's menu (TH.3; TH-start, the menu's project-row variant). Settings comes with the project panel (TH.5). */
type ProjectAction = "rename" | "mark" | "delete";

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

/** `1 needs you`, `3 need you`. */
const needYou = (n: number) => (n === 1 ? "1 needs you" : `${n} need you`);

/** Each project's tasks that run now and that wait on the person. */
type Tally = { running: number; waiting: number };

/**
 * A row's hover card (pi-desktop idea 7): the name the row may cut short, what runs and waits in it,
 * and when it was last active. The row carries one mark at most; the detail lives here.
 */
function RowCard({ title, tally, at }: { title: string; tally?: Tally; at?: string }) {
  const doing = tally ? meta(tally.running > 0 && `${counted(tally.running, "task")} running`, tally.waiting > 0 && needYou(tally.waiting)) : "";
  return (
    <div className="flex flex-col gap-1">
      <HoverCardTitle>{title}</HoverCardTitle>
      {tally && <p className="text-text-secondary">{doing || "Nothing running"}</p>}
      {at && <p className="text-text-secondary">{`Active ${ageWords(at)}`}</p>}
    </div>
  );
}

/** Tasks running and waiting, by project, from the shell's two reads. */
function useProjectTally(enabled: boolean): Map<string, Tally> {
  const { tasks: waiting } = useNeedsYou();
  const { running } = useRunningTasks(enabled);
  return useMemo(() => {
    const tally = new Map<string, Tally>();
    const add = (projectId: string, key: keyof Tally) => {
      const row = tally.get(projectId) ?? { running: 0, waiting: 0 };
      row[key] += 1;
      tally.set(projectId, row);
    };
    for (const task of running?.tasks ?? []) add(task.projectId, "running");
    for (const task of waiting) add(task.projectId, "waiting");
    return tally;
  }, [running, waiting]);
}

/**
 * A project row's one mark, in its worst item's colour (Count Badge rule): the needs-you square when a
 * task waits on the person, else the unread square the person left. Counts and running go in the card.
 */
function projectRowMark(project: Project, tally: Tally | undefined): NavMarkProp | undefined {
  if (tally && tally.waiting > 0) return { square: true, tone: "needs-you", label: needYou(tally.waiting) };
  return project.unread ? { square: true, label: "unread" } : undefined;
}

/** When a chat was last active, for its card. */
const chatAt = (s: Session) => s.updatedAt;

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
  const { sessions, refreshSessions } = useConversation();
  const openCreate = useOpenCreate();
  const projects = useProjects(sessions);
  // Recents is chats outside projects: a project's threads live under the project (TH.2).
  const recent = useMemo(() => sessions.filter((s) => s.kind !== "project_chat" && !s.projectId && !s.archivedAt).slice(0, RECENT_CHATS), [sessions]);
  const [recentsOpen, setRecentsOpen] = useRecentsOpen();
  // Read only while the sidebar shows: the phone's strip reads what runs on its own.
  const tally = useProjectTally(!collapsed);
  const latest = useMemo(() => lastActive(sessions), [sessions]);
  const [making, setMaking] = useState(false);
  const [showingInactive, setShowingInactive] = useState(false);
  const inactive = useInactiveProjects();
  const [acting, setActing] = useState<{ project: Project; action: ProjectAction } | null>(null);
  const toast = useToast();
  const offerUndo = useUndoToast();
  const openChat = route.kind === "session" ? route.id : null;
  const openProject = route.kind === "session" ? sessions.find((s) => s.id === route.id && s.kind === "project_chat")?.projectId : route.kind === "notes" ? route.project : route.kind === "project-settings" ? route.id : null;

  // Opening a project reads it: a mark the person left clears. A failure only leaves the dot until next time.
  const openedUnread = projects.find((p) => p.id === openProject && p.unread)?.id;
  useEffect(() => {
    if (openedUnread) api.updateProject(openedUnread, { unread: false }).then(projectsChanged, () => undefined);
  }, [openedUnread]);

  // Pin and Mark as unread change only the row, so a failure says so and nothing else moves.
  const mark = (project: Project, change: { pinned?: boolean; unread?: boolean }) =>
    void api.updateProject(project.id, change).then(projectsChanged, () => toast(`${project.name} couldn't be changed. Try again.`));

  // Make inactive at once, with Undo (TH.3): its chats are archived with it, still tagged to it, and it
  // leaves the sidebar. Its page goes Home.
  const deactivate = async (project: Project) => {
    try {
      await api.updateProject(project.id, { archived: true });
    } catch {
      toast(`${project.name} couldn't be made inactive. Try again.`);
      return;
    }
    projectsChanged();
    void refreshSessions();
    if (openProject === project.id) navigate("/");
    offerUndo({
      what: `${project.name} is inactive`,
      undo: () =>
        void api.updateProject(project.id, { archived: false }).then(
          () => {
            projectsChanged();
            void refreshSessions();
          },
          () => toast(`${project.name} couldn't be made active. Try again.`),
        ),
    });
  };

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
            current={openProject === p.id}
            mark={projectRowMark(p, tally.get(p.id))}
            hoverCard={<RowCard title={p.name} tally={tally.get(p.id) ?? { running: 0, waiting: 0 }} at={latest.get(p.id) ?? p.updatedAt} />}
            action={
              <OverflowMenu label={`More actions for ${p.name}`}>
                <AdaptiveMenuItem icon={p.pinned ? "pin--filled" : "pin"} shortcut="P" onSelect={() => mark(p, { pinned: !p.pinned })}>
                  {p.pinned ? "Unpin" : "Pin"}
                </AdaptiveMenuItem>
                {!p.unread && openProject !== p.id && (
                  <AdaptiveMenuItem icon="email--new" shortcut="U" onSelect={() => mark(p, { unread: true })}>
                    Mark as unread
                  </AdaptiveMenuItem>
                )}
                <AdaptiveMenuItem icon="edit" shortcut="R" onSelect={() => setActing({ project: p, action: "rename" })}>
                  Rename
                </AdaptiveMenuItem>
                <AdaptiveMenuItem icon="color-palette" shortcut="I" onSelect={() => setActing({ project: p, action: "mark" })}>
                  Icon and colour
                </AdaptiveMenuItem>
                <AdaptiveMenuItem icon="settings" shortcut="S" onSelect={() => navigate(projectSettingsPath(p.id))}>
                  Settings
                </AdaptiveMenuItem>
                <AdaptiveMenuSeparator />
                <AdaptiveMenuItem icon="archive" shortcut="A" onSelect={() => void deactivate(p)}>
                  Make inactive
                </AdaptiveMenuItem>
                <AdaptiveMenuItem icon="trash-can" shortcut="D" onSelect={() => setActing({ project: p, action: "delete" })}>
                  Delete
                </AdaptiveMenuItem>
              </OverflowMenu>
            }
          />
        ))}
        <NavItem label="New project" icon="add" onClick={() => setMaking(true)} />
        {inactive.length > 0 && <NavItem label="Inactive projects" icon="archive" count={inactive.length} onClick={() => setShowingInactive(true)} />}
      </NavSection>
      <NavSection title="Recents" open={recentsOpen} onOpenChange={setRecentsOpen}>
        {recent.map((s) => (
          <NavItem
            key={s.id}
            label={s.title?.trim() || UNTITLED_CHAT}
            href={sessionPath(s.id)}
            current={openChat === s.id}
            hoverCard={<RowCard title={s.title?.trim() || UNTITLED_CHAT} at={chatAt(s)} />}
          />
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
      {acting && (
        <Suspense fallback={null}>
          {acting.action === "rename" ? (
            <RenameProjectDialog project={acting.project} onClose={() => setActing(null)} />
          ) : acting.action === "mark" ? (
            <ProjectMarkDialog project={acting.project} onClose={() => setActing(null)} />
          ) : (
            <DeleteProjectQuestion
              project={acting.project}
              onClose={() => setActing(null)}
              onDeleted={() => {
                // Its chats left the project: the lists read them again, and an open page goes Home.
                void refreshSessions();
                if (openProject === acting.project.id) navigate("/");
                setActing(null);
              }}
            />
          )}
        </Suspense>
      )}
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
