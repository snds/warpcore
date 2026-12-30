import { lazy, Suspense, useEffect, useState } from "react";
import { markPendingSetting } from "./setting-rows";
import {
  AppFrameColumn,
  AppFrameInset,
  AppFramePageHead,
  Avatar,
  AvatarFallback,
  AvatarImage,
  Icon,
  SettingsFrame,
  useAppFrame,
  type NavMarkProp,
  type SettingsSection as FrameSection,
} from "@unicron/ui";
import type { UpdateStatus } from "@warpcore/contracts";
import { api } from "../chat/api";
import { HELPER_PAGE, SETTINGS_PATH_ROOT, SPEND_PATH, settingsPath, type SettingsSection } from "../chat/route";
import { DetailChrome } from "../shell/detail-chrome";
import { count } from "../shell/format";
import { loadAgain } from "../shell/load-again";
import { goBack, navigate, useRoute } from "../shell/navigation";
import { onThisComputer } from "../shell/projects";
import { useNewerBuild } from "../shell/new-version";
import { ShellNotices } from "../shell/notices";
import type { Theme } from "../theme";
import { AboutSettings } from "./about";
import { GeneralSettings, THEME_CHOICES } from "./general";
import { ProviderScreen, ProviderSettings, useProviderAddress } from "./models/provider-settings";
import { loadProviders, useProviders } from "./models/providers-store";
import { SourceSettings } from "./source-settings";
import { PastWorkSettings } from "./past-work";
import { ConnectorSettings } from "./connector-settings";
import { ProfileSettings } from "./profile-settings";
import { displayName, initialsOf, useAccountLine, useProfile } from "../shell/profile";

const ConnectorPages = lazy(() => loadAgain(() => import("./connectors")));
const HelperPage = lazy(() => loadAgain(() => import("./models/helper-page")).then((it) => ({ default: it.HelperPage })));
const ExpertSettings = lazy(() => loadAgain(() => import("./experts")).then((it) => ({ default: it.ExpertSettings })));
const SyncSettings = lazy(() => loadAgain(() => import("./sync")).then((it) => ({ default: it.SyncSettings })));
const Integrations = lazy(() => loadAgain(() => import("./integrations")));

/** The sections (Warpcore U-21), in order, with the one line under each title. */
const SECTIONS: { value: SettingsSection; label: string; icon: FrameSection["icon"]; description?: string }[] = [
  { value: "profile", label: "Profile", icon: "user--avatar", description: "Your name and photo." },
  { value: "general", label: "General", icon: "settings", description: "How Warpcore looks and behaves on this device." },
  { value: "sync", label: "Sync", icon: "renew" },
  { value: "past-work", label: "Past work", icon: "download", description: "Chats and projects from the apps you used before Warpcore." },
  { value: "about", label: "About", icon: "information", description: "Versions of this app and the server." },
  { value: "models", label: "Providers", icon: "machine-learning-model", description: "Where answers come from." },
  { value: "experts", label: "Experts", icon: "user--multiple" },
  { value: "integrations", label: "Integrations", icon: "cube", description: "Tools and skills you've added." },
  { value: "connectors", label: "Connectors", icon: "plug", description: "Apps your chats can use." },
];

/**
 * Spending, in the list (coverage canvas; desktop shell board): its own page (/spend), so Settings lists
 * everything there is to set, on a phone and a desktop. Only a server has it: on one computer each agent holds its
 * own limits, in Providers (Sean, 2026-12-26).
 */
const SPENDING = { value: "spending", label: "Spending", icon: "money", description: "Today's spend and the caps." } as const;

/** The server's own update status, for owners; null for anyone else (the API answers them 404) or until it answers. */
function useServerStatus() {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  useEffect(() => {
    let current = true;
    api.updates().then(
      (next) => current && setStatus(next),
      () => {},
    );
    return () => {
      current = false;
    };
  }, []);
  return status;
}

/** The connected providers, for the Models count: the section's own list, asked for once here. */
function useConnected() {
  const { data } = useProviders();
  useEffect(() => {
    if (!data) void loadProviders();
    // Once, as Settings opens; the section asks again when it opens.
  }, []);
  return data ? data.providers.filter((p) => p.connected) : null;
}

/**
 * The top of a phone's Settings landing (Sean's option A, 2026-11-28): who is signed in, on its own card; the
 * frame's group cards follow, each row saying what its section holds now.
 */
function PhoneOverview({ viewer, section }: { viewer: string | null | undefined; section: SettingsSection | null }) {
  const { phone } = useAppFrame();
  const profile = useProfile();
  const name = displayName(profile, viewer);
  const line = useAccountLine(viewer);
  return (
    <>
      {/* The page's name for a screen reader; the top bar shows it, as drawn. */}
      {phone && <h1 className="sr-only">Settings</h1>}
      {!section && <ShellNotices />}
      {viewer !== undefined && (
        // A card as wide as the groups under it: 16 from the screen.
        // A card as wide as the groups under it; the avatar centred on its two lines, its left edge on the
        // icon tiles below. A link to Profile, where the name and photo are set.
        <ul role="list" aria-label="Account" className="mx-4 rounded-xl bg-surface-sunken">
          <li>
            <a
              href={settingsPath("profile")}
              className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-text-body outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-(--line-focus)"
            >
              <Avatar size="lg">
                {profile?.image ? <AvatarImage src={profile.image} alt="" /> : null}
                <AvatarFallback>{initialsOf(name)}</AvatarFallback>
              </Avatar>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="type-body truncate">{profile?.name ?? line ?? "Not signed in"}</span>
                {viewer ? <span className="type-caption truncate text-muted-foreground">{profile?.name ? line : "Add your name and photo"}</span> : null}
              </span>
              <Icon name="chevron--right" tone="muted" />
            </a>
          </li>
        </ul>
      )}
    </>
  );
}

/**
 * Who is signed in, at the top of a desktop's section list (page review: "as on the phone"), in place of the
 * old email overline. A link to Profile, current while Profile is open.
 */
function DesktopAccount({ viewer, current }: { viewer: string | null | undefined; current: boolean }) {
  const profile = useProfile();
  const line = useAccountLine(viewer);
  if (viewer === undefined) return null;
  const name = displayName(profile, viewer);
  return (
    <AppFrameInset>
      <a
        href={settingsPath("profile")}
        aria-current={current ? "page" : undefined}
        className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-text-body outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-(--line-focus) aria-[current=page]:bg-surface-selected"
      >
        <Avatar>
          {profile?.image ? <AvatarImage src={profile.image} alt="" /> : null}
          <AvatarFallback>{initialsOf(name)}</AvatarFallback>
        </Avatar>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="type-label truncate">{profile?.name ?? line ?? "Not signed in"}</span>
          {viewer ? <span className="type-caption truncate text-muted-foreground">{profile?.name ? line : "Add your name and photo"}</span> : null}
        </span>
      </a>
    </AppFrameInset>
  );
}

/**
 * Settings, as a page of its own (Warpcore U-21, Desktop 12, Mobile 15), in Unicron's `SettingsFrame`
 * (decisions §5): its sections, each at its own address. From 1024 px the section list stands beside
 * the open section; narrower, the list is the screen and a section is pushed over it. `/settings` opens
 * General on a desktop, the first in the list. Opening a section moves focus to its heading, so a screen reader starts where
 * the eye does. Spend is its own page; a phone reaches it from the first row here.
 */
export function SettingsPage({ section, theme, onTheme, viewer }: { section: SettingsSection | null; theme: Theme; onTheme: (theme: Theme) => void; viewer?: string | null }) {
  const { phone, split } = useAppFrame();
  const server = useServerStatus();
  const newerBuild = useNewerBuild();
  const connected = useConnected();
  const provider = useProviderAddress();
  const route = useRoute();
  const integration = route.kind === "settings" && section === "integrations" ? route.item : null;
  const connector = route.kind === "settings" && section === "connectors" ? route.item : null;
  const open = section ?? (split ? "general" : null);

  // A provider's detail takes focus itself, as a layer or a pushed screen.
  // A row the command menu asked for: marked once this section has drawn it.
  useEffect(() => markPendingSetting(), [section]);
  useEffect(() => {
    if (!section || provider || integration || connector) return;
    const heading = document.querySelector<HTMLElement>('[data-slot="settings-frame-head"] h2');
    if (!heading) return;
    if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    // Only as a section opens; closing a provider's detail puts focus back on its row.
  }, [section]);

  const offered = server?.enabled && server.state === "available" ? server.offered : null;
  const update: NavMarkProp | undefined = offered || newerBuild ? { square: true, label: "update ready" } : undefined;
  // A phone's landing (Unicron 2.10, Sean's option A): group cards, each row saying what it holds now.
  const detail: Partial<Record<string, string>> = {
    models: connected ? (connected.length ? `${count(connected.length)} connected` : "None connected") : undefined,
    general: `${THEME_CHOICES.find((c) => c.value === theme)?.label} theme`,
    about: offered || newerBuild ? "Update ready" : undefined,
  };
  const group: Record<string, string> = { general: "App", sync: "App", "past-work": "App", about: "App", models: "Agents", experts: "Agents", integrations: "Agents", connectors: "Agents", spending: "Agents" };
  // Grouped the same on a phone and a desktop. Profile has no row: the account row above the list opens it.
  // No counts on rows (page review issue 3): only About's update mark, which needs the person.
  const sections: FrameSection[] = [...SECTIONS, ...(onThisComputer(viewer) ? [] : [SPENDING])].map((s) => ({
    value: s.value,
    label: s.label,
    icon: s.icon,
    description: s.description,
    listed: s.value !== "profile",
    group: group[s.value],
    detail: split ? undefined : detail[s.value],
    mark: s.value === "about" ? update : undefined,
  }));
  const current = SECTIONS.find((s) => s.value === open);

  // An integration, Find, and Updates are pages of their own, on every size.
  if (integration)
    return (
      <Suspense fallback={null}>
        <Integrations item={integration} />
      </Suspense>
    );
  // So are an app and each of its accounts.
  if (connector)
    return (
      <Suspense fallback={null}>
        <ConnectorPages item={connector} />
      </Suspense>
    );
  if (provider === HELPER_PAGE)
    return (
      <Suspense fallback={null}>
        <HelperPage />
      </Suspense>
    );
  // A phone pushes a provider's detail as its own screen, in place of Settings (U-22).
  if (phone && provider) return <ProviderScreen id={provider} />;
  // And Profile, which its landing reaches from the account card rather than a row: drawn as the frame draws a section.
  if (phone && section === "profile")
    return (
      <>
        <DetailChrome title="Profile" back={{ onBack: () => goBack(SETTINGS_PATH_ROOT), label: "Back to Settings" }} />
        <AppFrameColumn aria-label="Profile">
          <div data-slot="settings-frame-content" className="flex flex-col">
            <AppFrameInset>
              <div data-slot="settings-frame-head" className="flex flex-col pb-6">
                <h2 className="sr-only">Profile</h2>
                <p className="type-body text-text-secondary">{SECTIONS[0]!.description}</p>
              </div>
            </AppFrameInset>
            <AppFrameInset>
              <ProfileSettings viewer={viewer} />
            </AppFrameInset>
          </div>
        </AppFrameColumn>
      </>
    );

  return (
    <>
      {/* A pushed section is named in the top bar, as every pushed screen is (phone review G1). */}
      {phone && section && current && <DetailChrome title={current.label} back={{ onBack: () => goBack(SETTINGS_PATH_ROOT), label: "Back to Settings" }} />}
      <SettingsFrame
        sections={sections}
        value={open}
        onValueChange={(next) => (next === SPENDING.value ? navigate(SPEND_PATH) : next ? navigate(settingsPath(next as SettingsSection)) : goBack(SETTINGS_PATH_ROOT))}
        // The title row names the page (Settings | Models); the list starts with who is signed in.
        head={phone ? undefined : split ? <AppFramePageHead bar title="Settings" below={<DesktopAccount viewer={viewer} current={open === "profile"} />} /> : <AppFramePageHead title="Settings" />}
        overview={split ? undefined : <PhoneOverview viewer={viewer} section={section} />}
        phoneTitle="bar"
      >
        <AppFrameInset>
          {(split || section) && <ShellNotices align="start" />}
          {open === "profile" && <ProfileSettings viewer={viewer} />}
          {open === "models" && <ProviderSettings />}
          {open === "experts" && (
            <Suspense fallback={null}>
              <ExpertSettings />
            </Suspense>
          )}
          {open === "integrations" && (
            <Suspense fallback={null}>
              <Integrations item={null} />
            </Suspense>
          )}
          {open === "connectors" && (
            <div className="flex flex-col gap-10">
              <ConnectorSettings />
              {/* Only a server's work reads these: on one computer, agents reach npm and nothing else. */}
              {viewer && !onThisComputer(viewer) && <SourceSettings />}
            </div>
          )}
          {open === "past-work" && <PastWorkSettings />}
          {open === "general" && <GeneralSettings theme={theme} onTheme={onTheme} />}
          {open === "sync" && (
            <Suspense fallback={null}>
              <SyncSettings />
            </Suspense>
          )}
          {open === "about" && <AboutSettings newerBuild={newerBuild} />}
        </AppFrameInset>
      </SettingsFrame>
    </>
  );
}

