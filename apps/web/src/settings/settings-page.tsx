import { useEffect, useState } from "react";
import {
  AppFrameInset,
  AppFramePageHead,
  FieldRow,
  FieldRowAction,
  ListRow,
  SectionHeader,
  SettingsFrame,
  useAppFrame,
  type NavMarkProp,
  type SettingsSection as FrameSection,
} from "@unicron/ui";
import type { ProviderInfo, UpdateStatus } from "@warpcore/contracts";
import { api } from "../chat/api";
import { useAppStatus } from "../chat/conversation-state";
import { SETTINGS_PATH_ROOT, SPEND_PATH, settingsPath, type SettingsSection } from "../chat/route";
import { DetailChrome } from "../shell/detail-chrome";
import { count, meta } from "../shell/format";
import { goBack, navigate } from "../shell/navigation";
import { useNewerBuild } from "../shell/new-version";
import { ShellNotices } from "../shell/notices";
import { CapsLayer } from "../spend/caps-layer";
import type { Theme } from "../theme";
import { AboutSettings } from "./about";
import { AppearanceSettings } from "./appearance";
import { ProviderScreen, ProviderSettings, useProviderAddress } from "./models/provider-settings";
import { loadProviders, useProviders } from "./models/providers-store";
import { TaskSettings } from "./source-settings";

const usd = (n: number) => `$${n.toFixed(2)}`;

/** The four sections (Warpcore U-21), in order, with the one line under each title. */
const SECTIONS: { value: SettingsSection; label: string; icon: FrameSection["icon"]; description: string }[] = [
  { value: "models", label: "Models", icon: "machine-learning-model", description: "Accounts that answer when your desktop can't." },
  { value: "tasks", label: "Tasks", icon: "settings--adjust", description: "What a task may do without asking." },
  { value: "appearance", label: "Appearance", icon: "color-palette", description: "How Warpcore looks on this device." },
  { value: "about", label: "About", icon: "information", description: "Versions of this app and the server." },
];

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

/** The connected providers, for the Models count and the phone's drawn rows: the section's own list, asked for once here. */
function useConnected() {
  const { data } = useProviders();
  useEffect(() => {
    if (!data) void loadProviders();
    // Once, as Settings opens; the section asks again when it opens.
  }, []);
  return data ? data.providers.filter((p) => p.connected) : null;
}

/**
 * The phone's first rows (Mobile 15, decisions §5 and §8): Spend, the whole-app place, first; then the
 * drawn groups with what is true. Models: one row per connected provider. Budget: the daily cap, which
 * opens the Caps layer, and what happens at it. Review: the fact that every change is reviewed.
 */
function PhoneOverview({ connected, viewer, section }: { connected: ProviderInfo[] | null; viewer: string | null | undefined; section: SettingsSection | null }) {
  const { spend } = useAppStatus();
  // From 600 px the top bar holds the page's head and today's spend.
  const { phone } = useAppFrame();
  const [caps, setCaps] = useState(false);
  return (
    <>
      {/* The page's name for a screen reader; the top bar shows it, as drawn. */}
      {phone && <h1 className="sr-only">Settings</h1>}
      {!section && <ShellNotices />}
      {phone && (
        // A list row bleeds to the screen's edges and keeps its own 16 inside, so its words line up with the rows below.
        <ul role="list">
          <ListRow render={<li />} size="compact" title="Spend" status={spend ? `${usd(spend.todayUsd)} of ${usd(spend.capUsd)}` : undefined} onClick={() => navigate(SPEND_PATH)} />
        </ul>
      )}
      {connected && connected.length > 0 && (
        // A provider is a row with its name as written, saying Connected, that opens its detail (Warpcore U-21).
        <section aria-label="Models" className="flex flex-col">
          <SectionHeader title="Models" count={connected.length} inset={phone} />
          <ul role="list">
            {connected.map((p) => (
              <ListRow key={p.id} render={<li />} size="compact" title={p.label} status="Connected" onClick={() => navigate(settingsPath("models", p.id))} />
            ))}
          </ul>
        </section>
      )}
      <AppFrameInset>
        <SectionHeader title="Budget" />
        <FieldRow size="stacked" label="Daily cap" action={<FieldRowAction onClick={() => setCaps(true)}>Change</FieldRowAction>}>
          {spend ? usd(spend.capUsd) : "—"}
        </FieldRow>
        <FieldRow size="stacked" label="At the cap">
          Paid models wait until 00:00 UTC.
        </FieldRow>
        <SectionHeader title="Review" />
        <FieldRow size="stacked" label="Before anything lands">
          You review every task's changes.
        </FieldRow>
        {viewer !== undefined && <p className="type-meta pt-6 pb-2 text-text-label">{viewer ? meta("Signed in", viewer) : "Not signed in"}</p>}
        <SectionHeader title="All settings" count={SECTIONS.length} />
      </AppFrameInset>
      <CapsLayer open={caps} onOpenChange={setCaps} />
    </>
  );
}

/**
 * Settings, as a page of its own (Warpcore U-21, Desktop 12, Mobile 15), in Unicron's `SettingsFrame`
 * (decisions §5): four sections, each at its own address. From 1024 px the section list stands beside
 * the open section; narrower, the list is the screen and a section is pushed over it. `/settings` opens
 * Models on a desktop. Opening a section moves focus to its heading, so a screen reader starts where
 * the eye does. Spend is its own page; a phone reaches it from the first row here.
 */
export function SettingsPage({ section, theme, onTheme, viewer }: { section: SettingsSection | null; theme: Theme; onTheme: (theme: Theme) => void; viewer?: string | null }) {
  const { phone, split } = useAppFrame();
  const server = useServerStatus();
  const newerBuild = useNewerBuild();
  const connected = useConnected();
  const provider = useProviderAddress();
  const open = section ?? (split ? "models" : null);

  // A provider's detail takes focus itself, as a layer or a pushed screen.
  useEffect(() => {
    if (!section || provider) return;
    const heading = document.querySelector<HTMLElement>('[data-slot="settings-frame-head"] h2');
    if (!heading) return;
    if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    // Only as a section opens; closing a provider's detail puts focus back on its row.
  }, [section]);

  const offered = server?.enabled && server.state === "available" ? server.offered : null;
  const update: NavMarkProp | undefined = offered || newerBuild ? { square: true, label: "update ready" } : undefined;
  const sections: FrameSection[] = SECTIONS.map((s) => ({
    value: s.value,
    label: s.label,
    icon: s.icon,
    description: s.description,
    mark: s.value === "models" && connected?.length ? { count: connected.length, label: `${count(connected.length)} connected` } : s.value === "about" ? update : undefined,
  }));
  const current = SECTIONS.find((s) => s.value === open);

  // A phone pushes a provider's detail as its own screen, in place of Settings (U-22).
  if (phone && provider) return <ProviderScreen id={provider} />;

  return (
    <>
      {phone && section && current && <DetailChrome back={{ onBack: () => goBack(SETTINGS_PATH_ROOT), label: "Back to Settings" }} />}
      <SettingsFrame
        sections={sections}
        value={open}
        onValueChange={(next) => (next ? navigate(settingsPath(next as SettingsSection)) : goBack(SETTINGS_PATH_ROOT))}
        head={phone ? undefined : <AppFramePageHead overline={viewer ? meta("Settings", viewer) : viewer === null ? meta("Settings", "Not signed in") : "Settings"} title="Settings" />}
        overview={split ? undefined : <PhoneOverview connected={connected} viewer={viewer} section={section} />}
      >
        <AppFrameInset>
          {(split || section) && <ShellNotices column="reading" />}
          {open === "models" && <ProviderSettings />}
          {open === "tasks" && <TaskSettings />}
          {open === "appearance" && <AppearanceSettings theme={theme} onTheme={onTheme} />}
          {open === "about" && <AboutSettings newerBuild={newerBuild} />}
        </AppFrameInset>
      </SettingsFrame>
    </>
  );
}

