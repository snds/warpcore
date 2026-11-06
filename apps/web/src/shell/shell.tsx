import { useEffect, useState } from "react";
import {
  AppFrame,
  AppFrameDetail,
  AppFrameHeader,
  AppFrameMain,
  AppFrameNavItem,
  AppFramePivot,
  AppFramePivotEnd,
  AppFrameSidebar,
  Button,
  Icon,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  useViewport,
} from "@unicron/ui";
import { MeResponse } from "@warpcore/contracts";
import { Conversation } from "../chat/conversation";
import { ConversationList } from "../chat/conversation-list";
import { ConversationPanel } from "../chat/conversation-panel";
import { ConversationProvider, useConversation } from "../chat/conversation-state";
import { listModeFor, navigationFor } from "../layout/layout";
import { useTheme } from "../theme";
import { SettingsSheet } from "../settings/settings-sheet";
import { ConversationPanelProvider, ListPanelProvider, useConversationPanel } from "./list-panel";
import { NewVersionBanner } from "./new-version";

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

const LIST_KEY = "warpcore.listCollapsed";
const PANEL_KEY = "warpcore.panelOpen";

function readFlag(key: string) {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

/** A conversation and what belongs to it. There's no panel without a conversation for it to belong to. */
function ConversationArea() {
  const { session } = useConversation();
  const panel = useConversationPanel();
  const { setDocId } = panel;
  const sessionId = session?.id ?? null;
  // A canvas belongs to its conversation, so it doesn't stay open beside another one.
  const [shownFor, setShownFor] = useState(sessionId);
  if (shownFor !== sessionId) {
    setShownFor(sessionId);
    setDocId(null);
  }
  return (
    <AppFrameDetail open={panel.open && session !== null} onOpenChange={panel.setOpen} title="Conversation panel" id="warpcore.panel" detail={<ConversationPanel />}>
      <section aria-label="Conversation" className="flex h-full min-w-0 flex-1 flex-col bg-surface-slot">
        <h2 className="sr-only">Conversation</h2>
        <Conversation />
      </section>
    </AppFrameDetail>
  );
}

export function Shell() {
  const { width, widthClass, short, detailPlacement } = useViewport();
  const [theme, setTheme] = useTheme();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => readFlag(LIST_KEY));
  const [sheetOpen, setSheetOpen] = useState(false);
  const [besideOpen, setBesideOpen] = useState(() => readFlag(PANEL_KEY));
  // Not remembered: a sheet covering everything is a poor thing to come back to.
  const [panelSheetOpen, setPanelSheetOpen] = useState(false);
  const [docId, setDocId] = useState<string | null>(null);
  const viewer = useViewer();

  useEffect(() => {
    try {
      localStorage.setItem(LIST_KEY, collapsed ? "1" : "0");
      localStorage.setItem(PANEL_KEY, besideOpen ? "1" : "0");
    } catch {
      // Not remembered. It opens as it does the first time.
    }
  }, [collapsed, besideOpen]);

  const space = { width, widthClass, short, detailPlacement };
  const nav = navigationFor(space);
  const listMode = listModeFor(space);

  // A pinned list and its sheet are the same list, so moving between them shouldn't leave a sheet open.
  useEffect(() => {
    if (listMode === "pinned") setSheetOpen(false);
  }, [listMode]);
  useEffect(() => {
    if (detailPlacement !== "sheet") setPanelSheetOpen(false);
  }, [detailPlacement]);

  const settingsButton = (
    <Button variant="ghost" size="icon" aria-label="Settings" onClick={() => setSettingsOpen(true)}>
      <Icon name="settings" />
    </Button>
  );

  const list = {
    mode: listMode,
    open: listMode === "pinned" ? !collapsed : sheetOpen,
    toggle: () => (listMode === "pinned" ? setCollapsed((c) => !c) : setSheetOpen((o) => !o)),
    openSettings: () => setSettingsOpen(true),
  };

  const panel = {
    placement: detailPlacement,
    open: detailPlacement === "beside" ? besideOpen : detailPlacement === "sheet" ? panelSheetOpen : true,
    setOpen: detailPlacement === "beside" ? setBesideOpen : setPanelSheetOpen,
    docId,
    setDocId,
    viewer,
  };

  return (
    <AppFrame data-width={widthClass}>
      {/* Above the layout, so changing it never interrupts a reply. */}
      <ConversationProvider>
        <ListPanelProvider value={list}>
          <ConversationPanelProvider value={panel}>
            <SettingsSheet open={settingsOpen} onOpenChange={setSettingsOpen} theme={theme} onTheme={setTheme} viewer={viewer} />

            {nav === "pivot" && (
              // Unrelated places, one at a time. What belongs to a conversation is in its panel instead.
              <AppFramePivot aria-label="Places">
                <AppFrameNavItem icon="forum" label="Conversations" current onClick={() => setCollapsed(false)} />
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
                  <ConversationArea />
                </div>
              </div>
            </AppFrameMain>
          </ConversationPanelProvider>
        </ListPanelProvider>
      </ConversationProvider>
    </AppFrame>
  );
}
