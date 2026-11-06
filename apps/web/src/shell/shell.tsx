import { useEffect, useState } from "react";
import {
  AppFrame,
  AppFrameHeader,
  AppFrameMain,
  AppFrameNav,
  AppFrameNavEnd,
  AppFrameNavItem,
  Button,
  FoldPanes,
  Icon,
  Tabs,
  TabsList,
  TabsTrigger,
  ToggleGroup,
  ToggleGroupItem,
  useViewport,
  type IconName,
} from "@unicron/ui";
import { MeResponse } from "@warpcore/contracts";
import { ConversationProvider } from "../chat/conversation-state";
import { SLOTS, SLOT_LABEL, navigationFor, splitsOnFold, visibleSlots, type Slot } from "../layout/layout";
import { useTheme, type Theme } from "../theme";
import { ProvidersSheet } from "../settings/providers-sheet";
import { NewVersionBanner } from "./new-version";
import { SlotPanel } from "./slot-panel";
import { SlotPanes } from "./slot-panes";

const NEXT_THEME: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };
const THEME_ICON = { system: "contrast", light: "light_mode", dark: "dark_mode" } as const;
const THEME_LABEL: Record<Theme, string> = { system: "Theme: system", light: "Theme: light", dark: "Theme: dark" };

const SLOT_ICON: Record<Slot, IconName> = { conversation: "forum", canvas: "article", tasks: "task_alt" };

type Companion = Exclude<Slot, "conversation">;

function useViewer() {
  const [viewer, setViewer] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    fetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => setViewer(body ? MeResponse.parse(body).identity.email : null))
      .catch(() => setViewer(null));
  }, []);
  return viewer;
}

const SLOT_KEY = "warpcore.slot";

function readSlot(): { focus: Slot; companion: Companion } {
  const fallback = { focus: "conversation" as Slot, companion: "canvas" as Companion };
  try {
    const stored = JSON.parse(localStorage.getItem(SLOT_KEY) ?? "null") as { focus?: Slot; companion?: Companion } | null;
    return {
      focus: stored?.focus && SLOTS.includes(stored.focus) ? stored.focus : fallback.focus,
      companion: stored?.companion === "canvas" || stored?.companion === "tasks" ? stored.companion : fallback.companion,
    };
  } catch {
    return fallback;
  }
}

export function Shell() {
  const { widthClass, landscape, short, fold } = useViewport();
  const [focus, setFocus] = useState<Slot>(() => readSlot().focus);
  const [companion, setCompanion] = useState<Companion>(() => readSlot().companion);
  const [theme, setTheme] = useTheme();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const viewer = useViewer();

  // A reload comes back to the slot it left.
  useEffect(() => {
    try {
      localStorage.setItem(SLOT_KEY, JSON.stringify({ focus, companion }));
    } catch {
      // Not remembered. It opens on the conversation.
    }
  }, [focus, companion]);

  const space = { widthClass, landscape, short, fold };
  const nav = navigationFor(space);
  const slots = visibleSlots({ ...space, focus, companion });
  const nextTheme = () => setTheme(NEXT_THEME[theme]);

  return (
    <AppFrame data-width={widthClass}>
      <AppFrameHeader>
        <span className="font-semibold tracking-tight">Warpcore</span>

        {nav === "companion-toggle" && (
          <ToggleGroup
            aria-label="Beside the conversation"
            value={[companion]}
            onValueChange={(v: unknown[]) => {
              const next = v[0];
              if (next === "canvas" || next === "tasks") {
                setCompanion(next);
                setFocus(next);
              }
            }}
          >
            <ToggleGroupItem value="canvas">Canvas</ToggleGroupItem>
            <ToggleGroupItem value="tasks">Tasks</ToggleGroupItem>
          </ToggleGroup>
        )}

        {nav === "top-switcher" && (
          <Tabs value={focus} onValueChange={(v: unknown) => SLOTS.includes(v as Slot) && setFocus(v as Slot)}>
            <TabsList>
              {SLOTS.map((s) => (
                <TabsTrigger key={s} value={s}>
                  {SLOT_LABEL[s]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}

        <span className="ml-auto truncate text-sm text-muted-foreground" aria-live="polite">
          {viewer === undefined ? "" : viewer ?? "Not signed in"}
        </span>
        <Button variant="ghost" size="icon" aria-label={THEME_LABEL[theme]} onClick={nextTheme}>
          <Icon name={THEME_ICON[theme]} />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Model providers" onClick={() => setSettingsOpen(true)}>
          <Icon name="settings" />
        </Button>
      </AppFrameHeader>

      <AppFrameMain>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <NewVersionBanner />
          <div className="flex min-h-0 min-w-0 flex-1">
            {/* Above the slots, so changing layout never interrupts a reply. */}
            <ConversationProvider>
              <ProvidersSheet open={settingsOpen} onOpenChange={setSettingsOpen} />
              {slots.length > 1 && splitsOnFold(space) ? (
                // The fold is the line between them, so there's nothing to drag.
                <FoldPanes split="columns">
                  {slots.map((slot) => (
                    <SlotPanel key={slot} slot={slot} />
                  ))}
                </FoldPanes>
              ) : slots.length > 1 ? (
                // Nothing hovers on touch, so anything short of a laptop draws a grip to show the line moves.
                <SlotPanes slots={slots} withGrip={widthClass === "expanded"} />
              ) : (
                <SlotPanel slot={slots[0]!} />
              )}
            </ConversationProvider>
          </div>
        </div>
      </AppFrameMain>

      {nav === "app-nav" && (
        <AppFrameNav aria-label="Slots">
          {SLOTS.map((s) => (
            <AppFrameNavItem key={s} icon={SLOT_ICON[s]} label={SLOT_LABEL[s]} current={focus === s} onClick={() => setFocus(s)} />
          ))}
          {/* The header is gone when this is a rail, and the theme has to live somewhere. */}
          <AppFrameNavEnd>
            <Button variant="ghost" size="icon" aria-label="Model providers" onClick={() => setSettingsOpen(true)}>
              <Icon name="settings" />
            </Button>
            <Button variant="ghost" size="icon" aria-label={THEME_LABEL[theme]} onClick={nextTheme}>
              <Icon name={THEME_ICON[theme]} />
            </Button>
          </AppFrameNavEnd>
        </AppFrameNav>
      )}
    </AppFrame>
  );
}
