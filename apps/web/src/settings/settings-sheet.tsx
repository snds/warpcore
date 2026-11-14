import { useId, useState } from "react";
import {
  AdaptiveSheetContent,
  Button,
  Icon,
  Label,
  Sheet,
  SheetDescription,
  SheetBody,
  SheetHeader,
  SheetTitle,
  Switch,
  ToggleGroup,
  ToggleGroupItem,
} from "@unicron/ui";
import { readAutoUpdate, saveAutoUpdate, thisVersion } from "../shell/new-version";
import type { Theme } from "../theme";
import { ProviderSettings } from "./provider-settings";
import { ServerUpdates } from "./server-updates";
import type { SettingsPlace } from "./open-settings";
import { SourceSettings } from "./source-settings";
import { SpendSettings } from "./spend-settings";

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

function UpdateSettings({ open }: { open: boolean }) {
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
      {open && <ServerUpdates onVersion={setServerVersion} />}
    </section>
  );
}

/** The app's settings: how it looks, how it updates, and the cloud accounts behind its models. */
export function SettingsSheet({
  open,
  onOpenChange,
  theme,
  onTheme,
  viewer,
  place,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  viewer?: string | null;
  /** Where it opens to, when something in the app sent the person here. */
  place?: SettingsPlace | null;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <AdaptiveSheetContent>
        <SheetHeader>
          <SheetTitle>Settings</SheetTitle>
          <SheetDescription>How Warpcore looks and updates, what it may spend, the accounts behind its models, and where tasks download from.</SheetDescription>
        </SheetHeader>
        {/* Unicron's sheet keeps its header and close button still, and its body scrolls under them. */}
        <SheetBody>
          <div className="flex flex-col gap-6">
            <AppearanceSettings theme={theme} onTheme={onTheme} />
            <UpdateSettings open={open} />
            {open && <SpendSettings focus={place === "spend"} />}
            {open && <ProviderSettings focus={place === "providers"} />}
            {open && <SourceSettings />}
            {viewer && <p className="truncate text-xs text-muted-foreground">Signed in as {viewer}</p>}
          </div>
        </SheetBody>
      </AdaptiveSheetContent>
    </Sheet>
  );
}
