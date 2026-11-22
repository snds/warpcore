import { lazy, Suspense, useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { AppFrame, AppFrameMain, AppFrameTopBar, AppLockup, FloatButton, StatusItem, TopTab, TopTabs, useAppFrame, useViewport, type NavMarkProp } from "@unicron/ui";
import type { Spend } from "@warpcore/contracts";
import { ChatSection } from "../chat/chat-section";
import { ConversationProvider, useAppStatus } from "../chat/conversation-state";
import { ChatPanelsProvider, useListPanel } from "../chat/panel-state";
import { usd } from "../chat/provenance";
import { DOCS_PATH, SEARCH_PATH, SETTINGS_PATH_ROOT, SPEND_PATH, TASKS_PATH, type Section } from "../chat/route";
import { MonitorProvider } from "../monitor/monitor-banner";
import { WaitingTasksProvider, useNeedsYou } from "../tasks/tasks-state";
import { useTheme } from "../theme";
import { CREATE_LABEL, CreateProvider, createKindFor, useOpenCreate } from "./create";
import { DetailChromeHost, DetailChromeProvider } from "./detail-chrome";
import { moveAlong, useShellKeys } from "./keys";
import { goBack, navigate, settleAddress, useChatTabPath, useInAppLinks, useRoute, useSection } from "./navigation";
import { AppLoading, CantReach, FirstRun, SignedOut, useFirstRun } from "./focus-frame";
import { OwnNeedsYouProvider } from "./needs-you";
import { useNewerBuild } from "./new-version";
import { OFFLINE_SAID, ShellNoticesProvider, useShellNotices } from "./notices";
import { loadAgain } from "./load-again";
import { PhoneChrome } from "./phone-chrome";
import { FramePinProvider, PagePrimaryProvider, useFramePinned, usePrimaryClaimed } from "./primary";
import { RefreshProvider } from "./refresh";
import { useServerUpdateOffer, useViewer, ViewerProvider } from "./status";
import { ToastsProvider } from "./toasts";

// Chat is what the app opens on, so it loads with it. Every other place loads when it's first gone to,
// and again once the device is back if the network dropped while it was on its way (./load-again.ts).
const DocsSection = lazy(() => loadAgain(() => import("../docs/docs-section")).then((m) => ({ default: m.DocsSection })));
const TasksSection = lazy(() => loadAgain(() => import("../tasks/tasks-section")).then((m) => ({ default: m.TasksSection })));
const SpendPage = lazy(() => loadAgain(() => import("../spend/spend-page")).then((m) => ({ default: m.SpendPage })));
const SettingsPage = lazy(() => loadAgain(() => import("../settings/settings-page")).then((m) => ({ default: m.SettingsPage })));
const NotesPage = lazy(() => loadAgain(() => import("../notes/notes-page")).then((m) => ({ default: m.NotesPage })));
const SearchPage = lazy(() => loadAgain(() => import("../search/search-page")).then((m) => ({ default: m.SearchPage })));
// The two layers the keyboard opens are not in the first load. They are fetched once the app is idle,
// so the first press finds them there.
const loadCommandMenu = () => loadAgain(() => import("./command-menu"));
const loadKeysList = () => loadAgain(() => import("./keys-list"));
const CommandMenu = lazy(() => loadCommandMenu().then((m) => ({ default: m.CommandMenu })));
const KeysList = lazy(() => loadKeysList().then((m) => ({ default: m.KeysList })));

/** The Search field's id (search/search-page.tsx), so `/` can put the caret in it when Search is already open. */
const SEARCH_FIELD_ID = "search-words";

/**
 * The three sections, in the order the design draws them. Search, Spend and Settings are places, not sections.
 *
 * The design numbers the tabs (01, 02, 03) and draws the count of waiting tasks on Tasks (02). Unicron
 * 1.0's `TopTab` can draw both, but as text inside the link, which fails this app's accessibility checks:
 * the number's faint ink has too little contrast, and a control's name must hold the text it shows
 * ("01 Chat" is not in "Chat", "Tasks 02" is not in "Tasks, 2 need you"). So the tabs go without their
 * numbers, and Tasks shows a needs-you square with the count in its name, until Unicron draws both
 * outside the link's text. Then each tab takes `index`, and the mark becomes the count.
 */
const SECTIONS: { section: Section; label: string; icon: "chat" | "document" | "task"; path: string }[] = [
  { section: "chat", label: "Chat", icon: "chat", path: "/" },
  { section: "docs", label: "Docs", icon: "document", path: DOCS_PATH },
  { section: "tasks", label: "Tasks", icon: "task", path: TASKS_PATH },
];

/** "Tasks, 2 need you": how many tasks wait on the person, said with the Tasks tab's name. */
const needYou = (count: number) => (count === 1 ? "1 needs you" : `${count} need you`);

/**
 * Today's spend against the cap, as the top bar's one status and the way into Spend. Critical when
 * paid models are paused, marked with a warning near the cap, quiet otherwise. Nothing shows until
 * the server has answered, and at medium width it shortens to the amount but never hides.
 *
 * Near the cap it says so in words beside the warning mark (Warpcore 2): `Spend // near cap // $8.20 of
 * $10.00`. This is money, and a mark in quiet ink is easy to miss when it is the only sign.
 */
function SpendStatus({ spend, current, online }: { spend: Spend | null; current: boolean; online: boolean }) {
  // Highest first (Warpcore U-01): without the server there is no spend to tell, and no way into Spend.
  if (!online) return <StatusItem tone="neutral" mark="cloud--offline" text="Offline" announce={OFFLINE_SAID} />;
  if (!spend) return null;
  const paused = spend.state === "paused";
  const amount = `${usd(spend.todayUsd)} of ${usd(spend.capUsd)}`;
  return (
    <StatusItem
      tone={paused ? "critical" : "neutral"}
      mark={paused || spend.warning ? "warning--alt" : undefined}
      text={paused ? `Spend // paused // ${amount}` : spend.warning ? `Spend // near cap // ${amount}` : `Spend // ${amount}`}
      short={usd(spend.todayUsd)}
      href={SPEND_PATH}
      aria-current={current ? "page" : undefined}
    />
  );
}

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
 * The app's frame: the top bar from 600 px (the lockup, the three sections, today's spend, the
 * create button, Search and Settings), the phone's floating chrome under 600 px and on short
 * screens (`PhoneChrome`), and the section the address names under them. Over it, the two layers
 * the keyboard opens from anywhere: the command menu and the list of keys.
 *
 * On a phone Spend is reached through Settings, and from the top row's own mark once today's spend
 * nears the cap.
 */
function Frame({ viewer }: { viewer: string | null | undefined }) {
  const route = useRoute();
  const section = useSection();
  const list = useListPanel();
  const { layout } = useAppFrame();
  const { count: waiting, refresh: refreshNeedsYou } = useNeedsYou();
  // Read here, not inside the status: Unicron's bar fits itself to its content when the bar draws, so
  // the bar has to draw again when the spend arrives and its status gets its words.
  const { spend, refreshSpend, online, status } = useAppStatus();
  const [theme, setTheme] = useTheme();
  const openCreate = useOpenCreate();
  // One solid action per screen: while the page or a needs-you block holds one, create is a neutral button (./primary.tsx).
  const pageHasPrimary = usePrimaryClaimed();
  const newerBuild = useNewerBuild();
  const create = createKindFor(section);
  // The Chat tab goes back to the chat last open (Warpcore 3); the chat stays loaded under every page anyway.
  const chatPath = useChatTabPath();
  const inSettings = route.kind === "settings";
  const onSearch = route.kind === "search";
  // A phone: the bottom row along the foot, or the frame's trailing column on a short screen.
  const phone = layout === "phone" || layout === "rail";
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
  // Once the app has started: on a slow link, fetching them sooner held up the open chat's own reads.
  const started = status === "ready";
  const serverUpdate = useServerUpdateOffer(started);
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
  // Search from anywhere. Already there, the caret goes back to its field.
  const openSearch = () => {
    if (onSearch) document.getElementById(SEARCH_FIELD_ID)?.focus();
    else navigate(SEARCH_PATH);
  };

  useShellKeys({
    settings: () => navigate(SETTINGS_PATH_ROOT),
    chatList: list.toggle,
    commands: () => (layer === "commands" ? setLayer(null) : openLayer("commands")),
    search: openSearch,
    keysList: () => openLayer("keys"),
  });

  // Chat's root is the chat that's open. Pressing its tab again brings its list back; it doesn't go to another chat.
  const onTab = (to: Section) => (event: MouseEvent) => {
    if (to !== "chat" || section !== "chat") return;
    event.preventDefault();
    if (list.mode === "pinned" && !list.open) list.show();
    else if (route.kind === "chats") goBack("/");
  };

  const lockup = <AppLockup name="Warpcore" />;
  // One mark on the way into Settings while this app or its server has an update on offer. Never a toast or a strip.
  // A square, not the drawn "01": a count at the icon's corner is text the button's name would have to repeat.
  const update: NavMarkProp | undefined = newerBuild || serverUpdate ? { square: true, label: "update ready" } : undefined;
  const settings = <FloatButton size="m" label="Settings" icon="settings" current={inSettings ? "page" : undefined} mark={update} onClick={() => navigate(SETTINGS_PATH_ROOT)} />;
  // Search is a place, not a section: its button is the one marked while it's open, and no tab is.
  const search = <FloatButton size="m" label="Search" icon="search" current={onSearch ? "page" : undefined} onClick={openSearch} />;
  // The same mark on the tab and on a phone's tab: the needs-you square, with the count in the name.
  const waitingMark: NavMarkProp | undefined = waiting ? { square: true, tone: "needs-you", label: needYou(waiting) } : undefined;
  const tabs = (
    <TopTabs label="Sections" onKeyDown={moveAlong}>
      {SECTIONS.map((s) => (
        <TopTab
          key={s.section}
          href={s.section === "chat" ? chatPath : s.path}
          icon={s.icon}
          label={s.label}
          current={section === s.section}
          mark={s.section === "tasks" ? waitingMark : undefined}
          onClick={onTab(s.section)}
        />
      ))}
    </TopTabs>
  );
  // The chat list as its own screen is a pushed one, and the bar holds its way back.
  const back = route.kind === "chats" && list.mode === "pushed" ? { label: "Back", onBack: () => goBack("/") } : undefined;

  return (
    <RefreshProvider shell={refreshShell}>
      <AppFrameTopBar
        lockup={lockup}
        tabs={tabs}
        status={<SpendStatus spend={spend} current={route.kind === "spend"} online={online} />}
        action={pageHasPrimary ? undefined : { label: CREATE_LABEL[create], icon: "add", onClick: () => openCreate(create) }}
        actions={
          <>
            {pageHasPrimary && <FloatButton size="m" label={CREATE_LABEL[create]} icon="add" data-create="" onClick={() => openCreate(create)} />}
            {search}
            {settings}
          </>
        }
        back={back}
      />

      {/* A pushed screen's own rows: first in the tab order, as they were, but outside its scrolling column (./detail-chrome.tsx). */}
      <DetailChromeHost />

      <AppFrameMain>
        {status === "loading" && section !== "chat" ? (
          // The app's start (States 04): the shell stands, and the page shows its head and skeleton rows. Chat draws its own.
          <AppLoading place={section ?? route.kind} />
        ) : section === "chat" ? (
          <ChatSection />
        ) : (
          <Suspense fallback={null}>
            {section === "docs" ? (
              <DocsSection route={route} />
            ) : section === "tasks" ? (
              <TasksSection route={route} />
            ) : route.kind === "spend" ? (
              <SpendPage />
            ) : route.kind === "settings" ? (
              <SettingsPage section={route.section} theme={theme} onTheme={setTheme} viewer={viewer} />
            ) : route.kind === "search" ? (
              <SearchPage route={route} />
            ) : route.kind === "notes" ? (
              <NotesPage route={route} />
            ) : null}
          </Suspense>
        )}
      </AppFrameMain>

      {phone && (
        <PhoneChrome
          route={route}
          section={section}
          update={update}
          waiting={waitingMark}
          openSearch={openSearch}
        />
      )}

      <Suspense fallback={<KeysHeld />}>
        {used.commands && <CommandMenu open={layer === "commands"} onOpenChange={closeLayer("commands")} theme={theme} onTheme={setTheme} onKeys={() => openLayer("keys")} />}
      </Suspense>
      <Suspense fallback={null}>{used.keys && <KeysList open={layer === "keys"} onOpenChange={closeLayer("keys")} />}</Suspense>
    </RefreshProvider>
  );
}

/**
 * What the app shows once it knows whether it can open (Warpcore U-26): the focus frame while the
 * person is signed out, nothing could load, or a first run waits on a model; otherwise the shell.
 */
function Body({ viewer }: { viewer: string | null | undefined }) {
  const { status } = useAppStatus();
  const route = useRoute();
  const firstRun = useFirstRun(route);
  const { layout } = useAppFrame();
  if (status === "signed-out") return <SignedOut />;
  if (status === "failed") return <CantReach />;
  if (firstRun.show) return <FirstRun onDone={firstRun.done} />;
  return (
    <WaitingTasksProvider>
      <ChatPanelsProvider viewer={viewer}>
        <OwnNeedsYouProvider>
          <MonitorProvider>
            <ToastsProvider>
              {/* Above the notices: their needs-you block is drawn from there, and claims the screen's primary too. */}
              <PagePrimaryProvider>
                <ShellNoticesProvider phone={layout === "phone" || layout === "rail"}>
                  {/* Who's signed in, for a canvas on any screen. And the New task and New doc forms, over any screen. */}
                  <ViewerProvider value={viewer}>
                    <CreateProvider>
                      <DetailChromeProvider>
                        <Frame viewer={viewer} />
                      </DetailChromeProvider>
                    </CreateProvider>
                  </ViewerProvider>
                </ShellNoticesProvider>
              </PagePrimaryProvider>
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
    <AppFrame data-width={widthClass} layout={fold ? "phone" : undefined} minimized={pinned ? true : undefined}>
      {children}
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
