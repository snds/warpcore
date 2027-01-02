import { lazy, Suspense, useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { AppFrame, AppFrameMain, TitleRow, useAppFrame, useViewport, type NavMarkProp } from "@unicron/ui";
import { ChatSection } from "../chat/chat-section";
import { ConversationProvider, useAppStatus, useConversation } from "../chat/conversation-state";
import { useChatTitleMenu } from "../chat/chat-title-menu";
import { ChatPanelsProvider, useConversationPanel, useListPanel } from "../chat/panel-state";
import { HELPER_PAGE, SEARCH_PATH, SETTINGS_PATH_ROOT, settingsPath } from "../chat/route";
import { scopeFor } from "../search/hits";
import { MonitorProvider } from "../monitor/monitor-state";
import { Bell } from "../notifications/bell";
import { NotificationsProvider } from "../notifications/tray-state";
import { WaitingTasksProvider, useNeedsYou, useWork } from "../tasks/tasks-state";
import { useItemPlaces } from "../settings/integrations/names";
import { useTheme } from "../theme";
import { CreateProvider, createKindFor } from "./create";
import { DesktopWindowControls, windowControls } from "./desktop-window";
import { DetailChromeHost, DetailChromeProvider } from "./detail-chrome";
import { useShellKeys } from "./keys";
import { navigate, settleAddress, useCameFrom, useInAppLinks, useRoute, useSection } from "./navigation";
import { AppLoading, CantReach, FirstRun, SignedOut, useFirstRun } from "./focus-frame";
import { OwnNeedsYouProvider } from "./needs-you";
import { useNewerBuild } from "./new-version";
import { ShellNoticesProvider, useShellNotices } from "./notices";
import { loadAgain } from "./load-again";
import { PhoneChrome } from "./phone-chrome";
import { FramePinProvider, PagePrimaryProvider, useFramePinned } from "./primary";
import { RefreshProvider } from "./refresh";
import { useViewer, ViewerProvider } from "./status";
import { ShellSidebar, useSidebarCollapsed } from "./sidebar";
import { OPEN_HELP } from "./help";
import { useOfferedItem } from "../workspace/open-item";
import { placeTitle } from "./place-title";
import { onThisComputer, projectHref, useProjectNames } from "./projects";
import { ToastsProvider } from "./toasts";

// Chat is what the app opens on, so it loads with it. Every other place loads when it's first gone to,
// and again once the device is back if the network dropped while it was on its way (./load-again.ts).
const NoModelSheet = lazy(() => loadAgain(() => import("./no-model-sheet")).then((m) => ({ default: m.NoModelSheet })));
const DocsSection = lazy(() => loadAgain(() => import("../docs/docs-section")).then((m) => ({ default: m.DocsSection })));
const TasksSection = lazy(() => loadAgain(() => import("../tasks/tasks-section")).then((m) => ({ default: m.TasksSection })));
const TrayPage = lazy(() => loadAgain(() => import("../notifications/tray-page")).then((m) => ({ default: m.TrayPage })));
const AutomationsPage = lazy(() => loadAgain(() => import("../automations/automations-page")).then((m) => ({ default: m.AutomationsPage })));
const SpendPage = lazy(() => loadAgain(() => import("../spend/spend-page")).then((m) => ({ default: m.SpendPage })));
const ItemOffer = lazy(() => loadAgain(() => import("../workspace/item-offer")).then((m) => ({ default: m.ItemOffer })));
const WorkspacePage = lazy(() => loadAgain(() => import("../workspace/glance")).then((m) => ({ default: m.WorkspacePage })));
const ExpertChip = lazy(() => loadAgain(() => import("../chat/expert-chip")).then((m) => ({ default: m.ExpertChip })));
const SettingsPage = lazy(() => loadAgain(() => import("../settings/settings-page")).then((m) => ({ default: m.SettingsPage })));
const NotesPage = lazy(() => loadAgain(() => import("../notes/notes-page")).then((m) => ({ default: m.NotesPage })));
const ProjectsPage = lazy(() => loadAgain(() => import("../projects/projects-page")).then((m) => ({ default: m.ProjectsPage })));
const ProjectPage = lazy(() => loadAgain(() => import("../projects/project-page")).then((m) => ({ default: m.ProjectPage })));
const ProjectSettingsPage = lazy(() => loadAgain(() => import("../projects/project-settings")).then((m) => ({ default: m.ProjectSettingsPage })));
const SearchPage = lazy(() => loadAgain(() => import("../search/search-page")).then((m) => ({ default: m.SearchPage })));
// The two layers the keyboard opens are not in the first load. They are fetched once the app is idle,
// so the first press finds them there.
const loadCommandMenu = () => loadAgain(() => import("./command-menu"));
const loadKeysList = () => loadAgain(() => import("./keys-list"));
const CommandMenu = lazy(() => loadCommandMenu().then((m) => ({ default: m.CommandMenu })));
const KeysList = lazy(() => loadKeysList().then((m) => ({ default: m.KeysList })));
const HelpPages = lazy(() => loadAgain(() => import("./help-pages")).then((m) => ({ default: m.HelpPages })));

/** The Search field's id (search/search-page.tsx), so `/` can put the caret in it when Search is already open. */
const SEARCH_FIELD_ID = "search-words";

/** "Board, 2 need you": how many tasks wait on the person, said with the Board item's name. */
const needYou = (count: number) => (count === 1 ? "1 needs you" : `${count} need you`);

/**
 * Stands in for the command menu for the moment it takes to arrive, on a slow connection. What's
 * typed straight after Cmd or Ctrl + K is meant for the menu, so until it's there those keys go
 * nowhere: a "y" must never answer a task's question on the page behind.
 */
function KeysHeld() {
  useEffect(() => {
    const hold = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      event.stopPropagation();
      event.preventDefault();
    };
    window.addEventListener("keydown", hold, true);
    return () => window.removeEventListener("keydown", hold, true);
  }, []);
  return null;
}

/**
 * The app's frame: from 600 px the one left sidebar (T1.11: New, Search, Tasks, Docs, Projects,
 * Conversations, and the foot with today's spend and Settings) and the title row over the place
 * the address names; under 600 px and on short screens the phone's floating chrome (`PhoneChrome`).
 * Over it, the two layers the keyboard opens from anywhere: the command menu and the list of keys.
 */
function Frame({ viewer }: { viewer: string | null | undefined }) {
  const route = useRoute();
  const section = useSection();
  const list = useListPanel();
  const contextPanel = useConversationPanel();
  const { layout, back } = useAppFrame();
  const { count: waitingTasks, sessions: waitingSessions, refresh: refreshNeedsYou } = useNeedsYou();
  const { spend, refreshSpend, online, status, session, asking } = useAppStatusAndSession();
  const waiting = waitingTasks + asking;
  const [theme, setTheme] = useTheme();
  const newerBuild = useNewerBuild();
  const create = createKindFor(section);
  const onSearch = route.kind === "search";
  // A phone: the bottom row along the foot, or the frame's trailing column on a short screen.
  const phone = layout === "phone" || layout === "rail";
  const [sidebarCollapsed, setSidebarCollapsed] = useSidebarCollapsed();
  const sidebarHidden = layout === "expanded" && sidebarCollapsed;
  // What runs now, for the phone's status strip, is read with the notices (./notices.tsx).
  const { reloadRunning } = useShellNotices();
  // The shell's own reads, run with a section's when it fetches again (a pull, Check again, a second tap on its tab).
  const refreshShell = () => {
    refreshNeedsYou();
    refreshSpend();
    return reloadRunning();
  };

  // The command menu and the keys list: each loads when first opened, and neither has a phone form.
  const [layer, setLayer] = useState<"commands" | "keys" | null>(null);
  const [used, setUsed] = useState({ commands: false, keys: false });
  const openLayer = (which: "commands" | "keys") => {
    if (phone) return;
    setUsed((now) => (now[which] ? now : { ...now, [which]: true }));
    setLayer(which);
  };
  const closeLayer = (which: "commands" | "keys") => (open: boolean) => {
    if (!open) setLayer((now) => (now === which ? null : now));
  };
  // Help (audit G22) has a phone form, so it stands apart from the two keyboard layers. Null until first opened.
  const [help, setHelp] = useState<{ open: boolean; page?: string } | null>(null);
  useEffect(() => {
    const show = (event: Event) => {
      setLayer(null);
      setHelp({ open: true, page: (event as CustomEvent<string | undefined>).detail });
    };
    window.addEventListener(OPEN_HELP, show);
    return () => window.removeEventListener(OPEN_HELP, show);
  }, []);
  // One of Synapse's items that couldn't open in Synapse: a fix here, over whichever screen it was opened from.
  const offeredItem = useOfferedItem();
  // Once the app has started: on a slow link, fetching them sooner held up the open chat's own reads.
  const started = status === "ready";
  useEffect(() => {
    if (!started) return;
    const fetchLayers = () => {
      void loadCommandMenu().catch(() => {});
      void loadKeysList().catch(() => {});
    };
    if (typeof window.requestIdleCallback !== "function") {
      const timer = setTimeout(fetchLayers, 2_000);
      return () => clearTimeout(timer);
    }
    const idle = window.requestIdleCallback(fetchLayers, { timeout: 5_000 });
    return () => window.cancelIdleCallback(idle);
  }, [started]);
  useEffect(() => {
    if (!started) return;
    let stop: (() => void) | undefined;
    let left = false;
    void import("../follow/follow").then((it) => void (!left && (stop = it.follow())), () => {});
    return () => {
      left = true;
      stop?.();
    };
  }, [started]);
  // Search from anywhere (decision 10): on a desktop the Search layer, over the place it starts in; on a
  // phone the Search page. On the Search page already, the caret goes back to its field.
  const openSearch = () => {
    if (onSearch) document.getElementById(SEARCH_FIELD_ID)?.focus();
    else if (phone) navigate(SEARCH_PATH);
    else openLayer("commands");
  };
  const openSettings = () => navigate(SETTINGS_PATH_ROOT);

  useShellKeys({
    settings: openSettings,
    // From 600 px the sidebar takes Cmd or Ctrl + backslash itself; on a phone it brings the chat list.
    chatList: list.toggle,
    commands: () => (layer === "commands" ? setLayer(null) : openLayer("commands")),
    // Only where a chat is open: elsewhere there's no panel to show.
    panel: route.kind === "session" ? contextPanel.toggle : undefined,
    search: openSearch,
    keysList: () => openLayer("keys"),
  });

  // One mark on the way into Settings while this app has a newer build. The server's own update is a notification.
  const updateReady = Boolean(newerBuild);
  const update: NavMarkProp | undefined = updateReady ? { square: true, label: "update ready" } : undefined;
  // A phone's tab: the needs-you square, with the count in the name.
  // A drawn number is text the name would have to hold as drawn, which fails axe's label-content check.
  const waitingMark: NavMarkProp | undefined = waiting ? { square: true, tone: "needs-you", label: needYou(waiting) } : undefined;
  const projectNames = useProjectNames();
  const searchScope = scopeFor(route, session, (id) => projectNames.get(id));
  const places = useItemPlaces();
  const { sessions } = useConversation();
  const from = useCameFrom();
  // A thread's path starts with its project. The project's own chat is the project, so it has no parent.
  const thread = route.kind === "session" ? sessions.find((s) => s.id === route.id && s.kind !== "project_chat") : undefined;
  // A review is in its work's project, and goes by the chat that asked for it (never the project's own chat, which is the project).
  const reviewed = useWork(route.kind === "task-review" ? route.id : null);
  const asked = reviewed && sessions.find((s) => s.id === reviewed.sessionId && s.kind !== "project_chat");
  const threadOf = thread?.projectId ?? reviewed?.projectId ?? null;
  const threadProject = threadOf ? projectNames.get(threadOf) : undefined;
  const title = placeTitle(route, session, route.kind === "project" ? projectNames.get(route.id) : undefined, route.kind === "settings" && route.item ? places.get(route.item) : undefined, threadOf && threadProject ? { label: threadProject, href: projectHref({ id: threadOf }, sessions) } : undefined, asked?.title ?? reviewed?.title);
  // An open chat's name is its menu (rename, pin, delete), once, in the title row (page review, 2026-11-28).
  const chatMenu = useChatTitleMenu();
  const titleMenu = route.kind === "session" && session?.id === route.id ? chatMenu : null;
  // A pushed screen (a task over its list at medium width) goes up the way it came: the parent pops it, as Back does.
  // A review's parent is its project, so there Back is its own arrow.
  const reviewBack = reviewed && threadProject && back ? back.onBack : undefined;
  const parent = title.parent && back && !reviewBack ? { label: title.parent.label, onClick: back.onBack } : title.parent;

  return (
    <RefreshProvider shell={refreshShell}>
      {!phone && (
        <>
          <ShellSidebar
            route={route}
            section={section}
            reviewed={reviewed}
            create={create}
            viewer={viewer}
            spend={spend}
            online={online}
            waiting={waiting ? needYou(waiting) : undefined}
            update={updateReady}
            collapsed={sidebarCollapsed}
            onCollapsedChange={setSidebarCollapsed}
            openSearch={openSearch}
            openSettings={openSettings}
          />
          <TitleRow
            kind={(route.kind === "settings" && !((route.section === "integrations" || route.section === "connectors" || route.item === HELPER_PAGE) && route.item)) || route.kind === "project-settings" ? "settings" : "breadcrumb"}
            parent={parent}
            current={title.current}
            currentMenu={titleMenu?.items}
            status={
              titleMenu && session?.expert ? (
                <Suspense fallback={null}>
                  <ExpertChip session={session} />
                </Suspense>
              ) : undefined
            }
            sidebarToggle={
              sidebarHidden ? { label: "Show sidebar", onClick: () => setSidebarCollapsed(false), pressed: false } : undefined
            }
            // The bell lives at the sidebar's foot. With the sidebar hidden, or down to icons, it stands at the row's start.
            sidebarActions={sidebarHidden || layout === "medium" ? <Bell side="bottom" /> : undefined}
            back={from ? { label: `Back to ${from}`, onClick: () => window.history.back() } : reviewBack ? { label: "Back to the work", onClick: reviewBack } : undefined}
            panelToggle={
              // TH.5: no rail. The open chat's panel is shown or hidden from here (and ⌘.).
              route.kind === "session" && contextPanel.placement === "beside"
                ? {
                    label: contextPanel.open ? "Hide panel" : "Show panel",
                    onClick: contextPanel.toggle,
                    pressed: contextPanel.open,
                    needsYou: !contextPanel.open && Boolean(waitingSessions?.has(route.id)),
                  }
                : undefined
            }
          />
        </>
      )}

      {titleMenu?.layers}

      {/* A pushed screen's own rows: first in the tab order, as they were, but outside its scrolling column (./detail-chrome.tsx). */}
      <DetailChromeHost />

      <AppFrameMain>
        {status === "loading" && section !== "chat" ? (
          // The app's start (States 04): the shell stands, and the page shows its head and skeleton rows. Chat draws its own.
          <AppLoading route={route} />
        ) : section === "chat" ? (
          <ChatSection />
        ) : (
          <Suspense fallback={null}>
            {section === "docs" ? (
              <DocsSection route={route} />
            ) : section === "tasks" ? (
              <TasksSection route={route} />
            ) : route.kind === "spend" ? (
              onThisComputer(viewer) ? <ToProviders /> : <SpendPage />
            ) : route.kind === "workspace" ? (
              <WorkspacePage />
            ) : route.kind === "notifications" ? (
              <TrayPage />
            ) : route.kind === "automations" ? (
              <AutomationsPage />
            ) : route.kind === "settings" ? (
              <SettingsPage section={route.section} theme={theme} onTheme={setTheme} viewer={viewer} />
            ) : route.kind === "search" ? (
              <SearchPage route={route} />
            ) : route.kind === "notes" ? (
              <NotesPage route={route} />
            ) : route.kind === "projects" ? (
              <ProjectsPage />
            ) : route.kind === "project" ? (
              <ProjectPage id={route.id} view={route.view} />
            ) : route.kind === "project-settings" ? (
              <ProjectSettingsPage id={route.id} section={route.section} />
            ) : null}
          </Suspense>
        )}
      </AppFrameMain>

      {phone && (
        <PhoneChrome
          route={route}
          viewer={viewer}
          update={update}
          waiting={waitingMark}
          openSearch={openSearch}
        />
      )}

      <Suspense fallback={<KeysHeld />}>
        {used.commands && <CommandMenu open={layer === "commands"} onOpenChange={closeLayer("commands")} theme={theme} onTheme={setTheme} onKeys={() => openLayer("keys")} scope={searchScope} />}
      </Suspense>
      <Suspense fallback={null}>{used.keys && <KeysList open={layer === "keys"} onOpenChange={closeLayer("keys")} />}</Suspense>
      <Suspense fallback={null}>{help && <HelpPages key={help.page ?? ""} open={help.open} page={help.page} onOpenChange={(open) => setHelp((now) => (now ? { ...now, open } : now))} />}</Suspense>
      <Suspense fallback={null}>{offeredItem && <ItemOffer item={offeredItem} />}</Suspense>
    </RefreshProvider>
  );
}

/** The app's status and the open chat, read together for the frame. */
function useAppStatusAndSession() {
  const status = useAppStatus();
  const { session, sessions } = useConversation();
  // Chats waiting on an ask form's answers join the needs-you count (audit G4).
  const asking = sessions.filter((s) => s.asking && !s.archivedAt).length;
  return { ...status, session, asking };
}

/** An old link to Spend, on one computer: each agent holds its own limits there. */
function ToProviders() {
  useEffect(() => navigate(settingsPath("models"), { replace: true }), []);
  return null;
}

/**
 * What the app shows once it knows whether it can open (Warpcore U-26): the focus frame while the
 * person is signed out, nothing could load, or a first run waits on a model; otherwise the shell.
 */
function Body({ viewer }: { viewer: string | null | undefined }) {
  const { status } = useAppStatus();
  const route = useRoute();
  const firstRun = useFirstRun(route);
  const { layout, phone } = useAppFrame();
  if (status === "signed-out") return <SignedOut />;
  if (status === "failed") return <CantReach />;
  // A phone opens as usual, with the step as a sheet over it.
  if (firstRun.show && !phone) return <FirstRun onDone={firstRun.done} later={firstRun.later} />;
  return (
    <WaitingTasksProvider>
      <ChatPanelsProvider viewer={viewer}>
        <OwnNeedsYouProvider>
          <MonitorProvider>
            <ToastsProvider>
              <NotificationsProvider>
                {/* Above the notices: their needs-you block is drawn from there, and claims the screen's primary too. */}
                <PagePrimaryProvider>
                  <ShellNoticesProvider phone={layout === "phone" || layout === "rail"}>
                    {/* Who's signed in, for a canvas on any screen. And the New task and New doc forms, over any screen. */}
                    <ViewerProvider value={viewer}>
                      <CreateProvider>
                        <DetailChromeProvider>
                          <Frame viewer={viewer} />
                          {firstRun.show && (
                            <Suspense fallback={null}>
                              <NoModelSheet onLeave={firstRun.done} onLater={firstRun.later} />
                            </Suspense>
                          )}
                        </DetailChromeProvider>
                      </CreateProvider>
                    </ViewerProvider>
                  </ShellNoticesProvider>
                </PagePrimaryProvider>
              </NotificationsProvider>
            </ToastsProvider>
          </MonitorProvider>
        </OwnNeedsYouProvider>
      </ChatPanelsProvider>
    </WaitingTasksProvider>
  );
}

/** The frame, pinned to its scrolled form on a phone while a screen's strip stands in the bottom row (./primary.tsx). */
function Framed({ children, widthClass, fold }: { children: ReactNode; widthClass: string; fold: boolean }) {
  const pinned = useFramePinned();
  return (
    <AppFrame data-width={widthClass} layout={fold ? "phone" : undefined} minimized={pinned ? true : undefined} windowControls={windowControls()}>
      {children}
      <DesktopWindowControls />
    </AppFrame>
  );
}

export function Shell() {
  const { widthClass, detailPlacement } = useViewport();
  const section = useSection();
  // An address from before the sections had their own becomes today's before anything reads it.
  useState(settleAddress);
  useInAppLinks();
  const viewer = useViewer();

  return (
    // Chat ends in its composer, at its column's foot: nothing scrolls under a phone's bottom row there, so its fade goes (app-extension.css).
    <div className="contents" data-composer-foot={section === "chat" ? "" : undefined}>
      {/* On a book-pose fold 1.0's desktop shell has gutters outside its fold grid, so nothing in it lands on
          the fold. Its phone shell has none, so the conversation and its panel still take a side each. */}
      <FramePinProvider>
        <Framed widthClass={widthClass} fold={detailPlacement === "fold"}>
          {/* Above the layout and every section, so changing either never interrupts a reply. */}
          <ConversationProvider>
            <Body viewer={viewer} />
          </ConversationProvider>
        </Framed>
      </FramePinProvider>
    </div>
  );
}
