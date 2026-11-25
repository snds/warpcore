import type { MouseEvent } from "react";
import { AppFrameBottomRow, AppFrameTopRow, AppLockup, FloatButton, TabBar, TabBarItem, TopBar, useViewport, type NavMarkProp } from "@unicron/ui";
import { CHATS_PATH, PROJECTS_PATH, SETTINGS_PATH_ROOT, TASKS_PATH, type Route, type Section } from "../chat/route";
import { useConversation } from "../chat/conversation-state";
import { createKindFor } from "./create";
import { DetailChrome, useDetailChromeShown } from "./detail-chrome";
import { goBack, navigate } from "./navigation";
import { ShellStrip } from "./notices";
import { QuickCreate, useSwipeUp } from "./quick-create";
import { useRunReselect } from "./refresh";

/** The phone's tabs (Warpcore canvas, Phone: floating tab bar): Home, Board, Projects, Chats. */
export type PhoneTab = "home" | "board" | "projects" | "chats";
const TABS: { tab: PhoneTab; label: string; icon: "home" | "dashboard" | "folder" | "chat"; path: string }[] = [
  { tab: "home", label: "Home", icon: "home", path: "/" },
  { tab: "board", label: "Board", icon: "dashboard", path: TASKS_PATH },
  { tab: "projects", label: "Projects", icon: "folder", path: PROJECTS_PATH },
  { tab: "chats", label: "Chats", icon: "chat", path: CHATS_PATH },
];

/**
 * Which tab a place is under. A chat in a project is under Projects, any other chat under Chats.
 * Docs and a project's notes sit under Projects, where the phone reaches them. Search, Spend and
 * Settings are under none.
 */
export function phoneTab(route: Route, projectChat: boolean): PhoneTab | null {
  switch (route.kind) {
    case "home":
      return "home";
    case "tasks":
    case "task-new":
    case "task":
    case "task-review":
      return "board";
    case "projects":
    case "notes":
    case "docs":
    case "doc":
      return "projects";
    case "session":
      return projectChat ? "projects" : "chats";
    case "new":
    case "chats":
      return "chats";
    default:
      return null;
  }
}

/** Under this width the lockup keeps its mark and drops the wordmark (Warpcore U-02). */
const WORDMARK_FROM = 360;

export type PhoneChromeProps = {
  route: Route;
  section: Section | null;
  /** The mark on Settings while an update is on offer. */
  update?: NavMarkProp;
  /** The needs-you mark on Board. */
  waiting?: NavMarkProp;
  openSearch: () => void;
};

/**
 * The phone's floating chrome (rules.md 6; Mobile 06, States 02, States 03; Warpcore U-02, U-03),
 * on Unicron's frame parts, which place it by themselves: the rows on a phone, the trailing column
 * on a short screen, nothing from 600 px.
 *
 * - Top row: the lockup (its mark only under 360 px) and Settings, with the update mark.
 * - Bottom row: Search, the tab bar (Home, Board, Projects, Chats; the needs-you mark on Board), and create,
 *   which a hold or a swipe up turns into quick create.
 * - The status strip: the one notice that matters most now (./notices.tsx `pickStrip`).
 * - Search keeps the bottom row, with Search `current` and no tab active, and has a back button
 *   on top, as Mobile 13 draws it. Spend and Settings are pushed screens: a back button and
 *   nothing at the bottom (Mobile 14, Mobile 15).
 * - A pushed screen's own `DetailChrome` takes both rows while it's mounted.
 */
export function PhoneChrome({ route, section, update, waiting, openSearch }: PhoneChromeProps) {
  const { width } = useViewport();
  const detail = useDetailChromeShown();
  const onSearch = route.kind === "search";
  const inSettings = route.kind === "settings";
  const searchSwipe = useSwipeUp(openSearch);
  const reselect = useRunReselect(route);
  const { session } = useConversation();
  const tab = phoneTab(route, route.kind === "session" && session?.id === route.id && Boolean(session.projectId));
  const back = () => goBack("/");

  const strip = <ShellStrip />;

  if (route.kind === "spend" || inSettings) {
    return (
      <>
        <DetailChrome back={back} title={inSettings ? "Settings" : undefined} />
        {strip}
      </>
    );
  }

  const top = onSearch ? (
    <AppFrameTopRow>
      <TopBar onBack={back} />
    </AppFrameTopRow>
  ) : (
    <AppFrameTopRow
      lockup={<AppLockup name="Warpcore" showName={width < WORDMARK_FROM ? false : undefined} />}
      actions={<FloatButton size="l" label="Settings" icon="settings" current={inSettings ? "page" : undefined} mark={update} onClick={() => navigate(SETTINGS_PATH_ROOT)} />}
    />
  );

  return (
    <>
      {!detail && top}
      {strip}
      {!detail && (
        <AppFrameBottomRow
          start={<FloatButton size="l" label="Search" icon="search" current={onSearch ? "page" : undefined} onClick={openSearch} {...searchSwipe} />}
          tabs={
            // Links: each section has an address. No tab is active on Search, Spend or Settings.
            <TabBar label="Sections" navigation="links" value={tab ?? undefined}>
              {TABS.map((item) => (
                <TabBarItem
                  key={item.tab}
                  value={item.tab}
                  href={item.path}
                  icon={item.icon}
                  label={item.label}
                  mark={item.tab === "board" ? waiting : undefined}
                  onClick={(event: MouseEvent) => {
                    // A second press on the active tab: its root, its top, and every read again (decisions §8).
                    // The link would go to the same place again, so the press is ours.
                    if (item.tab !== tab) return;
                    event.preventDefault();
                    if (item.tab === "board") reselect("tasks");
                    else navigate(item.path);
                  }}
                />
              ))}
            </TabBar>
          }
          end={<QuickCreate kind={createKindFor(section)} />}
        />
      )}
    </>
  );
}
