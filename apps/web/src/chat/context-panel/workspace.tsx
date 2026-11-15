import { lazy, Suspense, useState, type ReactNode } from "react";
import {
  AppFrameCompanion,
  ContextPanel,
  FilterChip,
  FilterChipGroup,
  FloatButton,
  ResizableHandle,
  ResizablePane,
  ResizablePanes,
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  useResizablePanesLayout,
  useViewport,
  type ContextPanelState,
  type ContextPanelTab,
} from "@unicron/ui";
import { refocusSoon } from "../../shell/focus";
import { useConversation } from "../conversation-state";
import { useContextControls, useConversationPanel } from "../panel-state";
import { useChatDocs, useChatTasks, useDecidedDiffs } from "./data";
import { artifactsCount, filesCount, shownCount, tasksCount, tasksLive, type ContextTab } from "./state";

// The tabs' bodies load when the panel first shows one, not with the chat: the panel starts as the rail.
const TasksTab = lazy(() => import("./tasks-tab").then((m) => ({ default: m.TasksTab })));
const FilesTab = lazy(() => import("./files-tab").then((m) => ({ default: m.FilesTab })));
const ArtifactsTab = lazy(() => import("./interim-tabs").then((m) => ({ default: m.ArtifactsTab })));
const EnvsTab = lazy(() => import("./interim-tabs").then((m) => ({ default: m.EnvsTab })));

/** The panel's name, everywhere it shows: beside the chat, as a sheet, on a fold. */
export const CONTEXT_LABEL = "Context";

const TAB_WORDS: Record<ContextTab, { label: string; icon: ContextPanelTab["icon"] }> = {
  tasks: { label: "Tasks", icon: "task" },
  artifacts: { label: "Artifacts", icon: "code" },
  envs: { label: "Envs", icon: "cloud" },
  files: { label: "Files", icon: "document" },
};

/** Where focus goes once a control of the panel has swapped it for another form. */
export const FOCUS = {
  /** The open panel's chosen tab. */
  tab: () => document.querySelector<HTMLElement>('[data-slot="context-panel"][data-state="open"] [role="tab"][aria-selected="true"]'),
  /** The rail's expand button. */
  expand: () => document.querySelector<HTMLElement>('[data-slot="context-panel"][data-state="rail"] button'),
  /** The chat head's Show context. */
  show: () => document.querySelector<HTMLElement>("[data-show-context]"),
};

/** A length knob in px, read once from the page, as Unicron's own panes read theirs. */
function knob(name: string, fallbackRem: number): number {
  const root = typeof document === "undefined" ? null : document.documentElement;
  const value = root ? getComputedStyle(root).getPropertyValue(name).trim() : "";
  const rem = root ? parseFloat(getComputedStyle(root).fontSize) || 16 : 16;
  if (value.endsWith("rem")) return parseFloat(value) * rem;
  if (value.endsWith("px")) return parseFloat(value);
  return fallbackRem * rem;
}

/**
 * The conversation's least width beside the panel (Warpcore U-03: never under 480). Unicron's knob
 * for it, `--c-app-frame-beside-min`, is re-mapped to 320 by a stand-in in app-extension.css for the
 * old one-panel layout, so the brief's number is here until that stand-in goes (B1 hand-off).
 */
const CHAT_MIN_REM = 30;

/** The panel's widths: 400 by default, 320 to 560 (the knobs), each with the 12 after the rule; the chat keeps 480 and its 24 before it. */
function paneSizes() {
  const step = knob("--spacing", 0.25);
  return {
    panel: knob("--c-app-frame-context-panel", 25) + 3 * step,
    min: knob("--c-app-frame-context-panel-min", 20) + 3 * step,
    max: knob("--c-app-frame-context-panel-max", 35) + 3 * step,
    chat: CHAT_MIN_REM * knob("--warpcore-no-such-knob", 1) + 6 * step,
  };
}

/** What every form of the panel shows: the four tabs with their counts, and the chosen tab's body. */
function useContextContent(sessionId: string | null, showing: boolean) {
  const panel = { ...useConversationPanel(), ...useContextControls() };
  const { tasks } = useChatTasks();
  const docs = useChatDocs(sessionId, `${panel.tab}:${panel.docId}:${panel.state}:${showing}`);
  const diffs = useDecidedDiffs(tasks ?? [], showing && panel.tab === "files");
  const list = tasks ?? [];
  const tabs: ContextPanelTab[] = [
    { value: "tasks", ...TAB_WORDS.tasks, count: tasks ? shownCount(tasksCount(list)) : undefined, live: tasksLive(list), liveLabel: "running" },
    { value: "artifacts", ...TAB_WORDS.artifacts, count: tasks ? shownCount(artifactsCount(docs, list)) : undefined },
    { value: "envs", ...TAB_WORDS.envs },
    { value: "files", ...TAB_WORDS.files, count: tasks ? shownCount(filesCount(list, diffs)) : undefined },
  ];
  const body =
    sessionId === null ? null : <Suspense fallback={null}>{panel.tab === "tasks" ? (
      <TasksTab sessionId={sessionId} />
    ) : panel.tab === "artifacts" ? (
      <ArtifactsTab sessionId={sessionId} />
    ) : panel.tab === "envs" ? (
      <EnvsTab />
    ) : (
      <FilesTab tasks={tasks} diffs={diffs} />
    )}</Suspense>;
  return { tabs, body };
}

/**
 * Outside the beside panel (a sheet, a fold) the tabs are Filter Chips choosing one of four. The
 * chips beside the chat are Unicron's tab strip, which only `ContextPanel` draws.
 */
function TabChips({ tabs }: { tabs: ContextPanelTab[] }) {
  const panel = useContextControls();
  return (
    <FilterChipGroup label="Context tabs" value={panel.tab} onValueChange={(value) => panel.setTab(value as ContextTab)}>
      {tabs.map((tab) => (
        <FilterChip key={tab.value} value={tab.value} count={tab.count}>
          {tab.label}
        </FilterChip>
      ))}
    </FilterChipGroup>
  );
}

function ContextBody({ tabs, body }: { tabs: ContextPanelTab[]; body: ReactNode }) {
  const { tab } = useContextControls();
  return (
    <div className="flex flex-col gap-4">
      <TabChips tabs={tabs} />
      <div role="region" aria-label={TAB_WORDS[tab].label}>
        {body}
      </div>
    </div>
  );
}

/**
 * The chat workspace around a conversation (Warpcore U-09, chat workspace 01, 04 and 05): the
 * conversation, then its context panel.
 *
 * - Expanded: beside the chat, open (resizable, 320 to 560), a 48 px rail (the default) with
 *   **Hide context** at its foot, or hidden (the chat alone, the focus head bringing it back). The
 *   state is kept on the device. Open, the conversation takes the room left; otherwise it keeps to
 *   the reading column.
 * - Medium width and a phone: the conversation alone, and the panel a sheet from the side (medium)
 *   or covering the screen (a phone, a short screen).
 * - A book-pose fold: the panel always open in the far half.
 *
 * The conversation stays mounted while the panel changes form, so a draft or a scroll survives it.
 */
export function ChatWorkspace({ children }: { children: ReactNode }) {
  const panel = { ...useConversationPanel(), ...useContextControls() };
  const { session } = useConversation();
  const { widthClass, short } = useViewport();
  const sessionId = session?.id ?? null;
  const beside = panel.placement === "beside";
  const state: ContextPanelState = sessionId === null ? "hidden" : beside ? panel.state : "hidden";
  const showing = sessionId !== null && (beside ? state === "open" : panel.open);
  const { tabs, body } = useContextContent(sessionId, showing);
  const [sizes] = useState(paneSizes);
  const open = state === "open";

  const layout = useResizablePanesLayout({ id: "warpcore.context", panelIds: open ? ["chat", "context"] : ["chat"] });

  const onPanelState = (next: ContextPanelState) => {
    if (next === "rail") {
      panel.ask("collapse");
      refocusSoon(FOCUS.expand);
    } else if (next === "open") {
      panel.ask("expand");
      refocusSoon(FOCUS.tab);
    }
  };

  // Unicron's rail item names its count in plain digits ("3") under a two-digit mark ("03"), which
  // fails WCAG 2.5.3 (label in name). The rail shows the glyphs and the live ink, and the counts
  // wait for Unicron; the open tabs show theirs (a Unicron gap, in the B1 hand-off).
  const shownTabs = state === "rail" ? tabs.map(({ count: _count, ...rest }) => rest) : tabs;

  const contextPanel = (
    <ContextPanel
      label={CONTEXT_LABEL}
      state={state}
      onStateChange={onPanelState}
      tabs={shownTabs}
      value={panel.tab}
      onValueChange={(value) => panel.setTab(value as ContextTab)}
      collapseLabel="Collapse context"
      expandLabel="Expand context"
    >
      {body}
    </ContextPanel>
  );

  if (panel.placement === "fold") {
    return (
      <AppFrameCompanion open={sessionId !== null} onOpenChange={() => {}} title={CONTEXT_LABEL} detail={<ContextBody tabs={tabs} body={body} />}>
        {children}
      </AppFrameCompanion>
    );
  }

  if (!beside) {
    const covers = widthClass === "compact" || short;
    return (
      <>
        <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">{children}</div>
        <Sheet open={panel.open && sessionId !== null} onOpenChange={panel.setOpen}>
          <SheetContent side={covers ? "bottom" : "right"} size="md" height={covers ? "full" : undefined} aria-label={CONTEXT_LABEL}>
            <SheetHeader>
              <SheetTitle>{CONTEXT_LABEL}</SheetTitle>
            </SheetHeader>
            <SheetBody>
              <ContextBody tabs={tabs} body={body} />
            </SheetBody>
          </SheetContent>
        </Sheet>
      </>
    );
  }

  const followed = state !== "hidden";
  return (
    <div data-context={state} className="flex h-full min-h-0 min-w-0 flex-1">
      <div className="flex h-full min-h-0 min-w-0 flex-1">
        <ResizablePanes defaultLayout={layout.defaultLayout} onLayoutChanged={layout.onLayoutChanged}>
          <ResizablePane id="chat" minSize={`${sizes.chat}px`}>
            <div className={`flex h-full min-h-0 min-w-0 flex-col ${followed ? "pe-6" : ""}`}>
              {/* Open, the conversation takes the room left. Otherwise it keeps to the reading column (cw-04, cw-05). */}
              <div className={`flex h-full min-h-0 w-full min-w-0 flex-col ${open ? "" : "mx-auto max-w-(--c-app-frame-reading)"}`}>{children}</div>
            </div>
          </ResizablePane>
          {open && <ResizableHandle label="Resize context" withGrip />}
          {open && (
            // The conversation's 480 wins over the panel's 560 where both don't fit.
            <ResizablePane id="context" defaultSize={`${sizes.panel}px`} minSize={`${sizes.min}px`} maxSize={`${sizes.max}px`}>
              {/* The 12 after the rule; the panel takes the rest of the pane (its width knob follows the drag). */}
              <div className="h-full min-h-0 ps-3 [--c-app-frame-context-panel:calc(100%-var(--spacing)*3)]">{contextPanel}</div>
            </ResizablePane>
          )}
        </ResizablePanes>
      </div>
      {state === "rail" && (
        <div className="grid h-full min-h-0 shrink-0 grid-rows-[minmax(0,1fr)_auto] justify-items-center ps-3 rule-l">
          {contextPanel}
          <FloatButton
            label="Hide context"
            icon="side-panel--close"
            onClick={() => {
              panel.ask("hide");
              refocusSoon(FOCUS.show);
            }}
          />
        </div>
      )}
    </div>
  );
}
