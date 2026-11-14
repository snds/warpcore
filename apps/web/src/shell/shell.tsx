import { lazy, Suspense, useEffect, useState, type MouseEvent } from "react";
import { AppFrame, AppFrameBottomRow, AppFrameMain, AppFrameTopBar, AppFrameTopRow, AppLockup, FloatButton, StatusItem, TopTab, TopTabs, useAppFrame, useViewport, type NavMarkProp } from "@unicron/ui";
import type { Spend } from "@warpcore/contracts";
import { ChatSection } from "../chat/chat-section";
import { ConversationProvider, useAppStatus } from "../chat/conversation-state";
import { ChatPanelsProvider, useListPanel } from "../chat/panel-state";
import { usd } from "../chat/provenance";
import { CHATS_PATH, DOCS_PATH, SETTINGS_PATH_ROOT, SPEND_PATH, TASKS_PATH, type Route, type Section } from "../chat/route";
import { MonitorBanner } from "../monitor/monitor-banner";
import { NeedsYouProvider, useNeedsYou } from "../tasks/tasks-state";
import { useTheme } from "../theme";
import { CREATE_LABEL, CreateProvider, createKindFor, useOpenCreate } from "./create";
import { moveAlong, useShellKeys } from "./keys";
import { goBack, navigate, settleAddress, useInAppLinks, useRoute, useSection } from "./navigation";
import { NewVersionBanner, useNewerBuild } from "./new-version";
import { ShellNoticesProvider } from "./notices";
import { useServerUpdateOffer, useViewer, ViewerProvider } from "./status";

// Chat is what the app opens on, so it loads with it. Every other place loads when it's first gone to.
const DocsSection = lazy(() => import("../docs/docs-section").then((m) => ({ default: m.DocsSection })));
const TasksSection = lazy(() => import("../tasks/tasks-section").then((m) => ({ default: m.TasksSection })));
const SpendPage = lazy(() => import("../spend/spend-page").then((m) => ({ default: m.SpendPage })));
const SettingsPage = lazy(() => import("../settings/settings-page").then((m) => ({ default: m.SettingsPage })));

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
 * Near the cap the design asks for Unicron's warning tone. Its ink on the stone ground is under the
 * contrast this app's checks hold small text to (4.5 to 1), so until Unicron's warning ink passes on
 * both grounds, near the cap keeps the quiet ink and says it with the warning mark.
 */
function SpendStatus({ spend, current }: { spend: Spend | null; current: boolean }) {
  if (!spend) return null;
  const paused = spend.state === "paused";
  const amount = `${usd(spend.todayUsd)} of ${usd(spend.capUsd)}`;
  return (
    <StatusItem
      tone={paused ? "critical" : "neutral"}
      mark={paused || spend.warning ? "warning--alt" : undefined}
      text={paused ? `Spend // paused // ${amount}` : `Spend // ${amount}`}
      short={usd(spend.todayUsd)}
      href={SPEND_PATH}
      aria-current={current ? "page" : undefined}
    />
  );
}

/**
 * A phone has no top bar, and its status strip isn't built yet. So the one thing the chat's head used
 * to say there still shows, beside Settings in the top row: today's spend once it nears the cap, or
 * that paid models are paused. Quiet otherwise, as it was. The words are short, since the row is.
 */
function SpendNearCap({ current }: { current: boolean }) {
  const { spend } = useAppStatus();
  if (!spend?.warning) return null;
  const paused = spend.state === "paused";
  return (
    <StatusItem
      tone={paused ? "critical" : "neutral"}
      mark="warning--alt"
      text={paused ? "Spend // paused" : `Spend // ${usd(spend.todayUsd)}`}
      href={SPEND_PATH}
      aria-current={current ? "page" : undefined}
    />
  );
}

/**
 * The search page is not built yet. Its address already works: it lands where today's two searches
 * are, the one in Docs or the one in the chat list.
 */
function SearchPlace({ route }: { route: Extract<Route, { kind: "search" }> }) {
  const docs = route.in === "docs";
  useEffect(() => navigate(docs ? DOCS_PATH : CHATS_PATH, { replace: true }), [docs]);
  return null;
}

/**
 * The app's frame: the top bar from 600 px (the lockup, the three sections, today's spend, the
 * create button and Settings), and the section the address names under it.
 *
 * A phone and a short screen keep a stand-in until the phone chrome is built: `AppFrameTopRow` with
 * the lockup and Settings, and `AppFrameBottomRow` with the sections as float buttons, which the
 * frame stands at its trailing edge on a short screen. Spend is reached through Settings there, and
 * from the top row's own mark once today's spend nears the cap.
 */
function Frame({ viewer }: { viewer: string | null | undefined }) {
  const route = useRoute();
  const section = useSection();
  const list = useListPanel();
  const { layout } = useAppFrame();
  const { count: waiting } = useNeedsYou();
  // Read here, not inside the status: Unicron's bar fits itself to its content when the bar draws, so
  // the bar has to draw again when the spend arrives and its status gets its words.
  const { spend } = useAppStatus();
  const [theme, setTheme] = useTheme();
  const openCreate = useOpenCreate();
  const newerBuild = useNewerBuild();
  const serverUpdate = useServerUpdateOffer();
  const create = createKindFor(section);
  const inSettings = route.kind === "settings";
  // A phone: the bottom row along the foot, or the frame's trailing column on a short screen.
  const phone = layout === "phone" || layout === "rail";

  useShellKeys({ settings: () => navigate(SETTINGS_PATH_ROOT), chatList: list.toggle });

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
  const settings = (size: "m" | "l") => (
    <FloatButton size={size} label="Settings" icon="settings" current={inSettings ? "page" : undefined} mark={update} onClick={() => navigate(SETTINGS_PATH_ROOT)} />
  );
  // The same mark on the tab and on a phone's button: the needs-you square, with the count in the name.
  const waitingMark: NavMarkProp | undefined = waiting ? { square: true, tone: "needs-you", label: needYou(waiting) } : undefined;
  const tabs = (
    <TopTabs label="Sections" onKeyDown={moveAlong}>
      {SECTIONS.map((s) => (
        <TopTab
          key={s.section}
          href={s.path}
          icon={s.icon}
          label={s.label}
          current={section === s.section}
          mark={s.section === "tasks" ? waitingMark : undefined}
          onClick={onTab(s.section)}
        />
      ))}
    </TopTabs>
  );
  // Unicron's floating rows are 48 high.
  const places = (
    <nav aria-label="Sections" className={layout === "rail" ? "flex flex-col gap-2" : "flex flex-1 justify-center gap-2"}>
      {SECTIONS.map((s) => (
        <FloatButton
          key={s.section}
          size="l"
          icon={s.icon}
          label={s.label}
          current={section === s.section ? "page" : undefined}
          mark={s.section === "tasks" ? waitingMark : undefined}
          onClick={() => {
            if (s.section === "chat" && section === "chat") {
              if (route.kind === "chats") goBack("/");
            } else navigate(s.path);
          }}
        />
      ))}
    </nav>
  );
  // The chat list as its own screen is a pushed one, and the bar holds its way back.
  const back = route.kind === "chats" && list.mode === "pushed" ? { label: "Back", onBack: () => goBack("/") } : undefined;

  return (
    <>
      <AppFrameTopBar
        lockup={lockup}
        tabs={tabs}
        status={<SpendStatus spend={spend} current={route.kind === "spend"} />}
        action={{ label: CREATE_LABEL[create], icon: "add", onClick: () => openCreate(create) }}
        actions={settings("m")}
        back={back}
      />
      <AppFrameTopRow
        lockup={lockup}
        actions={
          <>
            <SpendNearCap current={route.kind === "spend"} />
            {settings("l")}
          </>
        }
      />

      <AppFrameMain>
        {section === "chat" ? (
          <ChatSection viewer={viewer} />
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
              <SearchPlace route={route} />
            ) : null}
          </Suspense>
        )}
      </AppFrameMain>

      <AppFrameBottomRow tabs={places} />
    </>
  );
}

const NOTICES = (
  <>
    <NewVersionBanner />
    <MonitorBanner />
  </>
);

export function Shell() {
  const { widthClass, detailPlacement } = useViewport();
  // An address from before the sections had their own becomes today's before anything reads it.
  useState(settleAddress);
  useInAppLinks();
  const viewer = useViewer();

  return (
    // On a book-pose fold 1.0's desktop shell has gutters outside its fold grid, so nothing in it lands on
    // the fold. Its phone shell has none, so the conversation and its panel still take a side each.
    <AppFrame data-width={widthClass} layout={detailPlacement === "fold" ? "phone" : undefined}>
      {/* Above the layout and every section, so changing either never interrupts a reply. */}
      <ConversationProvider>
        <NeedsYouProvider>
          <ChatPanelsProvider viewer={viewer}>
            <ShellNoticesProvider notices={NOTICES}>
              {/* Who's signed in, for a canvas on any screen. And the New task and New doc forms, over any screen. */}
              <ViewerProvider value={viewer}>
                <CreateProvider>
                  <Frame viewer={viewer} />
                </CreateProvider>
              </ViewerProvider>
            </ShellNoticesProvider>
          </ChatPanelsProvider>
        </NeedsYouProvider>
      </ConversationProvider>
    </AppFrame>
  );
}
