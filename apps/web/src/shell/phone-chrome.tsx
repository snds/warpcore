import type { MouseEvent } from "react";
import {
  AppFrameBottomRow,
  AppFrameTopRow,
  AppLockup,
  Avatar,
  AvatarFallback,
  AvatarImage,
  FloatButton,
  IconTile,
  TabBar,
  TabBarItem,
  TopBar,
  useViewport,
  type NavMarkProp,
} from "@unicron/ui";
import {
  AUTOMATIONS_PATH,
  CHATS_PATH,
  PROJECTS_PATH,
  projectPath,
  projectSettingsPath,
  SETTINGS_PATH_ROOT,
  type Route,
} from "../chat/route";
import { useConversation } from "../chat/conversation-state";
import { DetailChrome, useDetailChromeKeepsTabs, useDetailChromeShown } from "./detail-chrome";
import { goBack, navigate } from "./navigation";
import { ShellStrip } from "./notices";
import { displayName, initialsOf, useProfile } from "./profile";
import { projectMark, useProjects } from "./projects";
import { useSwipeUp } from "./swipe-up";
import { useRunReselect } from "./refresh";

/**
 * The phone's tabs: Home, Chats, Automations, Projects, in the sidebar's order (one nav everywhere,
 * TH.2). Home holds the board (TH.4); Automations is TH.6's.
 */
export type PhoneTab = "home" | "chats" | "automations" | "projects";
const TABS: {
  tab: PhoneTab;
  label: string;
  icon: "home" | "folder" | "chat" | "timer";
  path: string;
}[] = [
  { tab: "home", label: "Home", icon: "home", path: "/" },
  { tab: "chats", label: "Chats", icon: "chat", path: CHATS_PATH },
  {
    tab: "automations",
    label: "Automations",
    icon: "timer",
    path: AUTOMATIONS_PATH,
  },
  { tab: "projects", label: "Projects", icon: "folder", path: PROJECTS_PATH },
];

/**
 * Which tab a place is under. A chat in a project is under Projects, any other chat under Chats.
 * Docs and a project's notes sit under Projects, where the phone reaches them. Search, Spend and
 * Settings are under none.
 */
export function phoneTab(route: Route, projectChat: boolean): PhoneTab | null {
  switch (route.kind) {
    case "home":
    case "tasks":
    case "task-new":
    case "task":
    case "task-review":
      return "home";
    case "projects":
    case "project":
    case "notes":
    case "docs":
    case "doc":
      return "projects";
    case "session":
      return projectChat ? "projects" : "chats";
    case "new":
    case "chats":
      return "chats";
    case "automations":
      return "automations";
    default:
      return null;
  }
}

/**
 * The project a place belongs to on a phone, and which of its own tabs is current: its page is
 * Threads, its notes Knowledge. Anywhere else, none: the app's tabs show.
 */
export function phoneProject(route: Route): { id: string } | null {
  if (route.kind === "project") return { id: route.id };
  if (route.kind === "notes" && route.project !== "me")
    return { id: route.project };
  return null;
}

/** Under this width the lockup keeps its mark and drops the wordmark (Warpcore U-02). */
const WORDMARK_FROM = 360;

export type PhoneChromeProps = {
  route: Route;
  /** The signed-in person: their photo or initials stand for Settings. */
  viewer?: string | null;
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
 * - Top row: the lockup (its mark only under 360 px) and Settings as the person's avatar, with the update mark.
 * - Bottom row: the tab bar (Home, Board, Projects, Chats; the needs-you mark on Board), then Search,
 *   which a swipe up opens too. No create button: Home's box starts a chat, and Board and Docs have
 *   New task and New doc in their heads (Warpcore canvas, Phone).
 * - The status strip: the one notice that matters most now (./notices.tsx `pickStrip`).
 * - Search keeps the bottom row, with Search `current` and no tab active, and has a back button
 *   on top, as Mobile 13 draws it. Spend and Settings are pushed screens: a back button and
 *   nothing at the bottom (Mobile 14, Mobile 15).
 * - A pushed screen's own `DetailChrome` takes both rows while it's mounted.
 */
export function PhoneChrome({
  route,
  viewer,
  update,
  waiting,
  openSearch,
}: PhoneChromeProps) {
  const { width } = useViewport();
  const detail = useDetailChromeShown();
  // A chat thread keeps the tabs under its composer (Sean, 2026-11-27: as Claude's phone app does).
  const keepsTabs = useDetailChromeKeepsTabs();
  const onSearch = route.kind === "search";
  // A project's settings are pushed like the app's: a back button to its page, nothing at the bottom.
  const inSettings =
    route.kind === "settings" || route.kind === "project-settings";
  const searchSwipe = useSwipeUp(openSearch);
  const reselect = useRunReselect(route);
  const { session, sessions } = useConversation();
  const projects = useProjects(sessions);
  const tab = phoneTab(
    route,
    route.kind === "session" &&
      session?.id === route.id &&
      Boolean(session.projectId),
  );
  const back = () => goBack("/");
  const project = phoneProject(route);
  const profile = useProfile();
  const name = displayName(profile, viewer);

  const strip = <ShellStrip />;

  if (route.kind === "spend" || route.kind === "workspace" || route.kind === "notifications" || inSettings) {
    return (
      <>
        <DetailChrome
          back={
            route.kind === "project-settings"
              ? () => goBack(projectPath(route.id))
              : back
          }
          title={inSettings ? "Settings" : route.kind === "spend" ? "Spend" : undefined}
        />
        {strip}
      </>
    );
  }

  // A project's page has one top row (coverage canvas, Project on a phone): Back, its mark and name, its Settings.
  const shown = project ? projects.find((p) => p.id === project.id) : undefined;
  const mark = shown ? projectMark(shown) : undefined;
  const projectTitle = shown ? (
    <span className="flex min-w-0 items-center gap-2">
      <IconTile icon={mark!.icon} swatch={mark!.swatch} size="s" />
      <span className="truncate">{shown.name}</span>
    </span>
  ) : undefined;
  const top =
    onSearch || project ? (
      <AppFrameTopRow>
        <TopBar
          onBack={project ? () => goBack(PROJECTS_PATH) : back}
          title={projectTitle}
          titleAs={route.kind === "project" ? "h1" : undefined}
          actions={
            shown ? (
              <FloatButton
                size="l"
                icon="settings"
                label={`Settings for ${shown.name}`}
                onClick={() => navigate(projectSettingsPath(shown.id))}
              />
            ) : undefined
          }
        />
      </AppFrameTopRow>
    ) : (
      <AppFrameTopRow
        // Every tab root draws its own page head, so the row never shows the lockup while a page loads: it
        // flashed "Warpcore" before each lazy page (Sean, 2026-11-30).
        headed
        lockup={
          <AppLockup
            name="Warpcore"
            showName={width < WORDMARK_FROM ? false : undefined}
          />
        }
        actions={
          // Settings from the avatar (Warpcore page review, 2026-11-28): the person's photo, not one more icon. Home's
          // head only: the other tabs' heads carry their own actions alone (page review, shared fix 11: at most two).
          route.kind === "home" ? (
          <FloatButton
            size="l"
            label="Settings"
            current={inSettings ? "page" : undefined}
            mark={update}
            onClick={() => navigate(SETTINGS_PATH_ROOT)}
          >
            <Avatar>
              {profile?.image ? <AvatarImage src={profile.image} alt="" /> : null}
              <AvatarFallback>{initialsOf(name)}</AvatarFallback>
            </Avatar>
          </FloatButton>
          ) : undefined
        }
      />
    );

  return (
    <>
      {!detail && top}
      {strip}
      {(!detail || keepsTabs) && (
        <AppFrameBottomRow
          tabs={
            // Links: each section has an address. No tab is active on Search, Spend or Settings.
            <TabBar
              label="Sections"
              navigation="links"
              value={tab ?? undefined}
            >
              {TABS.map((item) => (
                <TabBarItem
                  key={item.tab}
                  value={item.tab}
                  href={item.path}
                  icon={item.icon}
                  label={item.label}
                  mark={item.tab === "home" ? waiting : undefined}
                  onClick={(event: MouseEvent) => {
                    // A second press on the active tab: its root, its top, and every read again (decisions §8).
                    // The link would go to the same place again, so the press is ours.
                    if (item.tab !== tab) return;
                    event.preventDefault();
                    if (item.tab === "home") reselect("tasks", true);
                    else navigate(item.path);
                  }}
                />
              ))}
            </TabBar>
          }
          end={
            <FloatButton
              size="l"
              label="Search"
              icon="search"
              current={onSearch ? "page" : undefined}
              onClick={openSearch}
              {...searchSwipe}
            />
          }
        />
      )}
    </>
  );
}
