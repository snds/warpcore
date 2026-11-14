import { useEffect, useId, useState } from "react";
import { AppFrameColumn, Button, Icon, Label, Switch, ToggleGroup, ToggleGroupItem, useAppFrame } from "@unicron/ui";
import { SPEND_PATH, type SettingsSection } from "../chat/route";
import { navigate } from "../shell/navigation";
import { readAutoUpdate, saveAutoUpdate, thisVersion } from "../shell/new-version";
import { ShellNotices } from "../shell/notices";
import type { Theme } from "../theme";
import { ProviderSettings } from "./provider-settings";
import { ServerUpdates } from "./server-updates";
import { SourceSettings } from "./source-settings";

const THEMES: { value: Theme; label: string; icon: "sun" | "moon" | "contrast" }[] = [
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
  { value: "system", label: "System", icon: "contrast" },
];

function AppearanceSettings({ theme, onTheme }: { theme: Theme; onTheme: (theme: Theme) => void }) {
  return (
    <section aria-labelledby="settings-appearance" className="flex flex-col gap-2">
      <h3 id="settings-appearance" className="font-medium">
        Appearance
      </h3>
      <ToggleGroup
        aria-label="Theme"
        value={[theme]}
        onValueChange={(v: unknown[]) => {
          const next = THEMES.find((t) => t.value === v[0]);
          if (next) onTheme(next.value);
        }}
      >
        {THEMES.map(({ value, label, icon }) => (
          <ToggleGroupItem key={value} value={value}>
            <Icon name={icon} data-icon="inline-start" />
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </section>
  );
}

function UpdateSettings() {
  const [auto, setAuto] = useState(readAutoUpdate);
  const switchId = useId();
  // The server's version, for its owners; this page's build otherwise.
  const [serverVersion, setServerVersion] = useState<string | null>(null);
  const version = serverVersion ?? thisVersion();

  return (
    <section aria-labelledby="settings-updates" className="flex flex-col gap-3">
      <h3 id="settings-updates" className="font-medium">
        Updates
      </h3>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor={switchId}>Update automatically</Label>
          <p className="text-xs text-muted-foreground">
            A new version loads when you come back to the app, unless you're typing. Drafts are saved and replies carry on. Turned off, you'll be asked first.
          </p>
        </div>
        <Switch
          id={switchId}
          checked={auto}
          onCheckedChange={(on: boolean) => {
            setAuto(on);
            saveAutoUpdate(on);
          }}
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-xs text-muted-foreground">{version ? `Version ${version}` : "Development build"}</p>
        <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
          Reload app
        </Button>
      </div>
      <ServerUpdates onVersion={setServerVersion} />
    </section>
  );
}

/** The heading each address under `/settings` lands on. The sections keep today's names until Settings is rebuilt. */
const HEADING: Record<SettingsSection, string> = { models: "settings-providers", tasks: "settings-sources", appearance: "settings-appearance", about: "settings-updates" };

/**
 * Settings, as a page of its own: how Warpcore looks and updates, the accounts behind its models,
 * and where tasks download from. `/settings/<section>` scrolls to that section and puts focus on its
 * heading, so a screen reader starts where the eye does. What it may spend is its own page, Spend,
 * which the top bar opens; a phone has no top bar, so its Settings starts with the way there.
 */
export function SettingsPage({ section, theme, onTheme, viewer }: { section: SettingsSection | null; theme: Theme; onTheme: (theme: Theme) => void; viewer?: string | null }) {
  const { phone } = useAppFrame();
  useEffect(() => {
    if (!section) return;
    const heading = document.getElementById(HEADING[section]);
    if (!heading) return;
    if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
    heading.scrollIntoView({ block: "start" });
    heading.focus({ preventScroll: true });
  }, [section]);

  return (
    <AppFrameColumn aria-label="Settings">
      <div className="mx-auto flex w-full max-w-(--c-app-frame-reading) flex-col gap-6 px-3 pb-6 [&_h3:focus]:outline-none">
        <ShellNotices />
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold tracking-tight">Settings</h2>
          <p className="text-sm text-muted-foreground">How Warpcore looks and updates, the accounts behind its models, and where tasks download from.</p>
        </div>
        {phone && (
          <div className="flex">
            <Button variant="outline" onClick={() => navigate(SPEND_PATH)}>
              Spend
              <Icon name="arrow--right" data-icon="inline-end" />
            </Button>
          </div>
        )}
        <AppearanceSettings theme={theme} onTheme={onTheme} />
        <UpdateSettings />
        <ProviderSettings focus={section === "models"} />
        <SourceSettings />
        {viewer && <p className="truncate text-xs text-muted-foreground">Signed in as {viewer}</p>}
      </div>
    </AppFrameColumn>
  );
}
