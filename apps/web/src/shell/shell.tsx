import { useEffect, useState } from "react";
import {
  AppFrame,
  AppFrameHeader,
  AppFrameMain,
  AppFrameNav,
  AppFrameNavEnd,
  AppFrameNavItem,
  AppFramePivot,
  AppFramePivotEnd,
  AppFrameSidebar,
  Button,
  FoldPanes,
  Icon,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  ToggleGroup,
  ToggleGroupItem,
  useViewport,
  type IconName,
} from "@unicron/ui";
import { MeResponse } from "@warpcore/contracts";
import { ConversationList } from "../chat/conversation-list";
import { ConversationProvider } from "../chat/conversation-state";
import { SLOTS, SLOT_LABEL, listModeFor, navigationFor, splitsOnFold, visibleSlots, type Slot } from "../layout/layout";
import { useTheme } from "../theme";
import { SettingsSheet } from "../settings/settings-sheet";
import { ListPanelProvider } from "./list-panel";
import { NewVersionBanner } from "./new-version";
import { SlotPanel } from "./slot-panel";
import { SlotPanes } from "./slot-panes";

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
const LIST_KEY = "warpcore.listCollapsed";

function readCollapsed() {
  try {
    return localStorage.getItem(LIST_KEY) === "1";
  } catch {
    return false;
  }
}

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
  const { width, widthClass, landscape, short, fold } = useViewport();
  const [focus, setFocus] = useState<Slot>(() => readSlot().focus);
  const [companion, setCompanion] = useState<Companion>(() => readSlot().companion);
  const [theme, setTheme] = useTheme();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [sheetOpen, setSheetOpen] = useState(false);
  const viewer = useViewer();

  // A reload comes back to the slot it left.
  useEffect(() => {
    try {
      localStorage.setItem(SLOT_KEY, JSON.stringify({ focus, companion }));
      localStorage.setItem(LIST_KEY, collapsed ? "1" : "0");
    } catch {
      // Not remembered. It opens on the conversation.
    }
  }, [focus, companion, collapsed]);

  const space = { width, widthClass, landscape, short, fold };
  const nav = navigationFor(space);
  const listMode = listModeFor(space);
  const slots = visibleSlots({ ...space, focus, companion });

  // A pinned list and its sheet are the same list, so moving between them shouldn't leave a sheet open.
  useEffect(() => {
    if (listMode === "pinned") setSheetOpen(false);
  }, [listMode]);

  const choose = (slot: Slot) => {
    setFocus(slot);
    if (slot !== "conversation") setCompanion(slot);
  };

  const settingsButton = (
    <Button variant="ghost" size="icon" aria-label="Settings" onClick={() => setSettingsOpen(true)}>
      <Icon name="settings" />
    </Button>
  );

  const panel = {
    mode: listMode,
    open: listMode === "pinned" ? !collapsed : sheetOpen,
    toggle: () => (listMode === "pinned" ? setCollapsed((c) => !c) : setSheetOpen((o) => !o)),
  };

  return (
    <AppFrame data-width={widthClass}>
      {/* Above the slots, so changing layout never interrupts a reply. */}
      <ConversationProvider>
        <ListPanelProvider value={panel}>
          <SettingsSheet open={settingsOpen} onOpenChange={setSettingsOpen} theme={theme} onTheme={setTheme} viewer={viewer} />

          {nav === "pivot" && (
            <AppFramePivot aria-label="Slots">
              {SLOTS.map((s) => (
                <AppFrameNavItem key={s} icon={SLOT_ICON[s]} label={SLOT_LABEL[s]} current={slots.includes(s)} onClick={() => choose(s)} />
              ))}
              <AppFramePivotEnd>{settingsButton}</AppFramePivotEnd>
            </AppFramePivot>
          )}

          {listMode === "pinned" && !collapsed && (
            <AppFrameSidebar aria-label="Conversation list">
              <ConversationList viewer={viewer} onCollapse={() => setCollapsed(true)} />
            </AppFrameSidebar>
          )}

          <Sheet open={listMode === "sheet" && sheetOpen} onOpenChange={setSheetOpen}>
            <SheetContent side="left" aria-label="Conversation list">
              <SheetHeader>
                <SheetTitle>Conversations</SheetTitle>
              </SheetHeader>
              <ConversationList viewer={viewer} onChosen={() => setSheetOpen(false)} />
            </SheetContent>
          </Sheet>

          {nav !== "pivot" && (
            <AppFrameHeader>
              <span className="font-semibold tracking-tight">Warpcore</span>

              {nav === "companion-toggle" && (
                <ToggleGroup
                  aria-label="Beside the conversation"
                  value={[companion]}
                  onValueChange={(v: unknown[]) => {
                    const next = v[0];
                    if (next === "canvas" || next === "tasks") choose(next);
                  }}
                >
                  <ToggleGroupItem value="canvas">Canvas</ToggleGroupItem>
                  <ToggleGroupItem value="tasks">Tasks</ToggleGroupItem>
                </ToggleGroup>
              )}

              <span className="ml-auto truncate text-sm text-muted-foreground" aria-live="polite">
                {viewer === undefined ? "" : viewer ?? "Not signed in"}
              </span>
              {settingsButton}
            </AppFrameHeader>
          )}

          <AppFrameMain>
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <NewVersionBanner />
              <div className="flex min-h-0 min-w-0 flex-1">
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
              </div>
            </div>
          </AppFrameMain>

          {nav === "app-nav" && (
            <AppFrameNav aria-label="Slots">
              {SLOTS.map((s) => (
                <AppFrameNavItem key={s} icon={SLOT_ICON[s]} label={SLOT_LABEL[s]} current={focus === s} onClick={() => setFocus(s)} />
              ))}
              {/* The header is gone when this is a rail, and Settings has to live somewhere. */}
              <AppFrameNavEnd>{settingsButton}</AppFrameNavEnd>
            </AppFrameNav>
          )}
        </ListPanelProvider>
      </ConversationProvider>
    </AppFrame>
  );
}
