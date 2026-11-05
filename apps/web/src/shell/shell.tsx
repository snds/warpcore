import { useEffect, useState } from "react";
import { Button, Icon, Tabs, TabsList, TabsTrigger, ToggleGroup, ToggleGroupItem } from "@unicron/ui";
import { MeResponse } from "@warpcore/contracts";
import { ConversationProvider } from "../chat/conversation-state";
import { SLOTS, SLOT_LABEL, navigationFor, visibleSlots, type Slot } from "../layout/layout";
import { useViewport } from "../layout/use-viewport";
import { useTheme, type Theme } from "../theme";
import { SlotPanel } from "./slot-panel";
import { SlotPanes } from "./slot-panes";

const NEXT_THEME: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };
const THEME_ICON = { system: "contrast", light: "light_mode", dark: "dark_mode" } as const;
const THEME_LABEL: Record<Theme, string> = { system: "Theme: system", light: "Theme: light", dark: "Theme: dark" };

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

export function Shell() {
  const { breakpoint, landscape } = useViewport();
  const [focus, setFocus] = useState<Slot>("conversation");
  const [companion, setCompanion] = useState<Companion>("canvas");
  const [theme, setTheme] = useTheme();
  const viewer = useViewer();

  const nav = navigationFor(breakpoint, landscape);
  const slots = visibleSlots({ breakpoint, landscape, focus, companion });

  return (
    <div className="flex h-full flex-col bg-surface-canvas text-foreground" data-breakpoint={breakpoint}>
      <header className="flex h-[var(--c-shell-bar-height)] shrink-0 items-center gap-3 border-b bg-surface-chrome px-4">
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
        <Button variant="ghost" size="icon" aria-label={THEME_LABEL[theme]} onClick={() => setTheme(NEXT_THEME[theme])}>
          <Icon name={THEME_ICON[theme]} />
        </Button>
      </header>

      <main className="flex min-h-0 flex-1">
        {/* Above the slots, so changing layout never interrupts a reply. */}
        <ConversationProvider>
          {slots.length > 1 ? (
            // Nothing hovers on touch, so a tablet draws a grip to show the line moves.
            <SlotPanes slots={slots} withGrip={breakpoint === "tablet"} />
          ) : (
            <SlotPanel slot={slots[0]!} />
          )}
        </ConversationProvider>
      </main>

      {nav === "bottom-tabs" && (
        <nav aria-label="Slots" className="flex h-[var(--c-phone-tabbar-height)] shrink-0 border-t bg-surface-chrome">
          {SLOTS.map((s) => (
            <Button
              key={s}
              variant="ghost"
              className="h-full flex-1 rounded-none"
              aria-current={focus === s ? "page" : undefined}
              onClick={() => setFocus(s)}
            >
              {SLOT_LABEL[s]}
            </Button>
          ))}
        </nav>
      )}
    </div>
  );
}
