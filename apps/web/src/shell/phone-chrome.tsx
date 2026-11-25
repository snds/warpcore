import type { MouseEvent } from "react";
import { AppFrameBottomRow, AppFrameTopRow, AppLockup, FloatButton, TabBar, TabBarItem, TopBar, useViewport, type NavMarkProp } from "@unicron/ui";
import { DOCS_PATH, SETTINGS_PATH_ROOT, TASKS_PATH, type Route, type Section } from "../chat/route";
import { createKindFor } from "./create";
import { DetailChrome, useDetailChromeShown } from "./detail-chrome";
import { goBack, navigate, useChatTabPath } from "./navigation";
import { ShellStrip } from "./notices";
import { QuickCreate, useSwipeUp } from "./quick-create";
import { useRunReselect } from "./refresh";

/** The three sections, as the phone's tab bar draws them: chat, document, board (Mobile 06; Tasks is the Board since Phase 4b). */
const TABS: { section: Section; label: string; icon: "chat" | "document" | "dashboard"; path: string }[] = [
  { section: "chat", label: "Chat", icon: "chat", path: "/" },
  { section: "docs", label: "Docs", icon: "document", path: DOCS_PATH },
  { section: "tasks", label: "Board", icon: "dashboard", path: TASKS_PATH },
];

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
 * - Bottom row: Search, the tab bar (Chat, Docs, Board; the needs-you mark on Board), and create,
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
  // The Chat tab goes back to the chat last open (Warpcore 3).
  const chatPath = useChatTabPath();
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
            <TabBar label="Sections" navigation="links" value={section ?? undefined}>
              {TABS.map((tab) => (
                <TabBarItem
                  key={tab.section}
                  value={tab.section}
                  href={tab.section === "chat" ? chatPath : tab.path}
                  icon={tab.icon}
                  label={tab.label}
                  mark={tab.section === "tasks" ? waiting : undefined}
                  onClick={(event: MouseEvent) => {
                    // A second press on the active tab: its root, its top, and every read again (decisions §8).
                    // The link would go to the same place again, so the press is ours.
                    if (tab.section !== section) return;
                    event.preventDefault();
                    reselect(tab.section);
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
