import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AppFrameCompanion,
  ContextPanel,
  ResizableHandle,
  ResizablePane,
  ResizablePanes,
  useResizablePanesLayout,
  useViewport,
  type ContextPanelState,
  type ContextPanelTab,
} from "@unicron/ui";
import type { Doc } from "@warpcore/contracts";
import { refocusSoon } from "../../shell/focus";
import { besideKey, closeBeside, useShownBeside } from "../beside";
import { useConversation } from "../conversation-state";
import { ContextBody, ContextSheet, CONTEXT_LABEL } from "../context-sheet";
import { chatPlace, useContextControls, useConversationPanel } from "../panel-state";
import { useChatDocs, useChatTasks, useDecidedDiffs } from "./data";
import { artifactsCount, filesCount, hasDiff, shownCount, tabsFor, tasksCount, tasksLive, type ContextTab } from "./state";
import { useProjectThreadCount } from "../../projects/thread-count";
import { useRoute } from "../../shell/navigation";

// The tabs' bodies load when the panel first shows one, not with the chat: the panel starts as the rail.
const TasksTab = lazy(() => import("./tasks-tab").then((m) => ({ default: m.TasksTab })));
const FilesTab = lazy(() => import("./files-tab").then((m) => ({ default: m.FilesTab })));
const ArtifactsTab = lazy(() => import("./artifacts-tab").then((m) => ({ default: m.ArtifactsTab })));
const EnvsTab = lazy(() => import("./envs-tab").then((m) => ({ default: m.EnvsTab })));
const ProjectThreads = lazy(() => import("../../projects/project-threads").then((m) => ({ default: m.ProjectThreads })));
const ProjectOverview = lazy(() => import("../../projects/project-overview").then((m) => ({ default: m.ProjectOverview })));
// The pane beside the chat loads when something first opens in it (U-10).
const BesidePane = lazy(() => import("../beside-pane").then((m) => ({ default: m.BesidePane })));

export { CONTEXT_LABEL };

/**
 * What the chat's context holds, for the places that point into it without showing it: the phone's
 * Chat sheet (its rows and counts) and the chat context strip. `openOn` shows the context on a tab:
 * the panel beside the chat, or the sheet.
 */
export type ContextReach = {
  tabs: ContextPanelTab[];
  /** This chat's canvases and notes, and its tasks with a diff: what the strip calls artifacts. */
  artifacts: { title: string; at: string }[] | null;
  openOn: (tab: ContextTab) => void;
};
const ContextReachContext = createContext<ContextReach>({ tabs: [], artifacts: null, openOn: () => {} });
export const useContextReach = () => useContext(ContextReachContext);

const TAB_WORDS: Record<ContextTab, { label: string; icon: ContextPanelTab["icon"] }> = {
  // TH.5: a project's panel is its threads and its context.
  threads: { label: "Threads", icon: "task" },
  overview: { label: "Context", icon: "folder" },
  tasks: { label: "Tasks", icon: "task" },
  artifacts: { label: "Artifacts", icon: "code" },
  envs: { label: "Envs", icon: "cloud" },
  files: { label: "Files", icon: "document" },
};

/** Where focus goes once a control of the panel has swapped it for another form. */
export const FOCUS = {
  /** The open panel's chosen tab. */
  tab: () => document.querySelector<HTMLElement>('[data-slot="context-panel"][data-state="open"] [role="tab"][aria-selected="true"]'),
  /** TH.5: the title row's Show context, once the panel is hidden. */
  expand: () => document.querySelector<HTMLElement>('[data-slot="title-row-panel-toggle"]'),
  /** The chat head's Show context. */
  show: () => document.querySelector<HTMLElement>("[data-show-context]"),
};

/** The chat's own room above and below where its column runs the frame's full height: the frame's 24, and the column's 8 on top. */
export const EDGE = "pt-8 pb-6";

/** A length knob in px, read once from the page, as Unicron's own panes read theirs. */
export function knob(name: string, fallbackRem: number): number {
  const root = typeof document === "undefined" ? null : document.documentElement;
  const value = root ? getComputedStyle(root).getPropertyValue(name).trim() : "";
  const rem = root ? parseFloat(getComputedStyle(root).fontSize) || 16 : 16;
  if (value.endsWith("rem")) return parseFloat(value) * rem;
  if (value.endsWith("px")) return parseFloat(value);
  return fallbackRem * rem;
}

/** The conversation's least width beside the panel (Warpcore U-03: never under 480). */
const CHAT_MIN_REM = 30;

/** The panel's widths: 360 by default (the 2.0 Right Panel), 320 to 560 (the knobs), each with the 12 after the rule; the chat keeps 480 and its 24 before it. */
function paneSizes() {
  const step = knob("--spacing", 0.25);
  return {
    panel: knob("--c-app-frame-context-panel", 25) + 3 * step,
    min: knob("--c-app-frame-context-panel-min", 20) + 3 * step,
    max: knob("--c-app-frame-context-panel-max", 35) + 3 * step,
    chat: CHAT_MIN_REM * knob("--warpcore-no-such-knob", 1) + 6 * step,
  };
}

/**
 * The beside pane's widths (Warpcore U-10, chat workspace 06): Unicron's knobs, the pane 696 by default
 * and 480 at least; the conversation keeps 400 at least. Each with the 24 on its side of the rule.
 */
const BESIDE_CHAT_MIN_REM = 25;
function besideSizes() {
  const step = knob("--spacing", 0.25);
  const rem = knob("--warpcore-no-such-knob", 1);
  return { pane: knob("--c-app-frame-beside", 43.5) + 6 * step, min: knob("--c-app-frame-beside-min", 30) + 6 * step, chat: BESIDE_CHAT_MIN_REM * rem + 6 * step };
}

/** What every form of the panel shows: the four tabs with their counts, and the chosen tab's body. */
function useContextContent(sessionId: string | null, showing: boolean, besideShown: string | null) {
  const panel = { ...useConversationPanel(), ...useContextControls() };
  const { session } = useConversation();
  const { tasks } = useChatTasks();
  // Read again when the pane beside the chat closes: what it showed may have changed or been made there.
  const docs = useChatDocs(sessionId, `${panel.tab}:${panel.state}:${showing}:${besideShown}`);
  // Read as soon as the panel or the sheet shows, on any tab, so the Files chip has its count from the start
  // and doesn't change as the person moves between tabs.
  const diffs = useDecidedDiffs(tasks ?? [], showing);
  const list = tasks ?? [];
  const projectId = session?.projectId ?? null;
  const route = useRoute();
  const place = chatPlace(session);
  const threads = useProjectThreadCount(place === "project" ? projectId : null);
  const words: Record<ContextTab, ContextPanelTab> = {
    threads: { value: "threads", ...TAB_WORDS.threads, count: threads === null ? undefined : shownCount(threads) },
    overview: { value: "overview", ...TAB_WORDS.overview },
    tasks: { value: "tasks", ...TAB_WORDS.tasks, count: tasks ? shownCount(tasksCount(list)) : undefined, live: tasksLive(list), liveLabel: "running" },
    artifacts: { value: "artifacts", ...TAB_WORDS.artifacts, count: tasks ? shownCount(artifactsCount(docs, list)) : undefined },
    envs: { value: "envs", ...TAB_WORDS.envs },
    files: { value: "files", ...TAB_WORDS.files, count: tasks ? shownCount(filesCount(list, diffs)) : undefined },
  };
  const tabs = tabsFor(place).map((value) => words[value]);
  // A sheet steps aside when a card takes the person somewhere else.
  const leave = panel.placement === "sheet" ? () => panel.setOpen(false) : undefined;
  const body =
    sessionId === null || session === null ? null : <Suspense fallback={null}>{panel.tab === "threads" && projectId ? (
      <ProjectThreads projectId={projectId} route={route} inPanel />
    ) : panel.tab === "overview" && projectId ? (
      <ProjectOverview projectId={projectId} />
    ) : panel.tab === "tasks" || panel.tab === "overview" || panel.tab === "threads" ? (
      <TasksTab sessionId={sessionId} />
    ) : panel.tab === "artifacts" ? (
      <ArtifactsTab sessionId={sessionId} onLeave={leave} />
    ) : panel.tab === "envs" ? (
      <EnvsTab session={session} />
    ) : (
      <FilesTab tasks={tasks} diffs={diffs} />
    )}</Suspense>;
  const artifacts = useMemo(
    () => (docs === null ? null : [...docs.map((doc: Doc) => ({ title: doc.title, at: doc.updatedAt })), ...list.filter(hasDiff).map((task) => ({ title: task.title, at: task.updatedAt }))]),
    [docs, list],
  );
  return { tabs, body, artifacts };
}

/**
 * The chat workspace around a conversation (Warpcore U-09, chat workspace 01, 04 and 05): the
 * conversation, then its context panel.
 *
 * - Expanded: beside the chat, open (resizable, 320 to 560), a 48 px rail (the default), its tiles
 *   Expand first, or hidden (the chat alone, the focus head bringing it back). The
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
  const shownBeside = useShownBeside(sessionId);
  const shownKey = shownBeside ? besideKey(shownBeside) : null;
  const { tabs, body, artifacts } = useContextContent(sessionId, showing, shownKey);
  // This chat's tasks, read again as the pane closes: a task made or decided there shows in the panel at once.
  const { reload: reloadTasks } = useChatTasks();
  const hadBeside = useRef(shownKey);
  useEffect(() => {
    if (hadBeside.current !== null && shownKey === null) reloadTasks();
    hadBeside.current = shownKey;
  }, [reloadTasks, shownKey]);
  const { setTab, setOpen, placement, ask } = panel;
  const openOn = useCallback(
    (tab: ContextTab) => {
      setTab(tab);
      if (placement === "beside") {
        ask("show");
        refocusSoon(FOCUS.tab);
      } else if (placement === "sheet") setOpen(true);
    },
    [ask, placement, setOpen, setTab],
  );
  const reach = useMemo<ContextReach>(() => ({ tabs, artifacts, openOn }), [artifacts, openOn, tabs]);
  const [sizes] = useState(paneSizes);
  const open = state === "open";
  // Beside the chat, the chat's column runs the frame's full height (ChatSection), so the rules and the panel's
  // ground reach the top and bottom edges (Sean, 2026-11-25). The content keeps its old place: 24 + 8 above, 24 below.
  const edge = beside ? EDGE : "";

  const layout = useResizablePanesLayout({ id: "warpcore.context", panelIds: open ? ["chat", "context"] : ["chat"] });

  // Something open beside the chat (U-10) takes the panel's place, and the list's.
  const [besideSize] = useState(besideSizes);
  const besideLayout = useResizablePanesLayout({ id: "warpcore.beside", panelIds: ["chat", "beside"] });
  const [maximizedFor, setMaximizedFor] = useState<string | null>(null);
  const maximized = shownKey !== null && maximizedFor === shownKey;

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
      // The title row's toggle shows and hides it (TH.5): one way, so no collapse button of its own.
      collapsible={false}
      expandLabel="Expand context"
    >
      {body}
    </ContextPanel>
  );

  const reached = (node: ReactNode) => <ContextReachContext.Provider value={reach}>{node}</ContextReachContext.Provider>;

  if (shownBeside && sessionId !== null && shownKey !== null) {
    const phone = widthClass === "compact" || short;
    const form = phone ? "screen" : panel.placement === "beside" ? "pane" : "column";
    const pane = (
      <Suspense fallback={null}>
        <BesidePane
          key={shownKey}
          sessionId={sessionId}
          beside={shownBeside}
          form={form}
          maximized={maximized}
          onMaximize={(on) => setMaximizedFor(on ? shownKey : null)}
          onClose={() => closeBeside(sessionId, shownBeside)}
        />
      </Suspense>
    );
    // A phone's pushed screen, or the whole column at medium width: the pane in the conversation's place.
    if (form !== "pane" || maximized) return reached(<div data-beside-open={form} className={`flex h-full min-h-0 min-w-0 flex-1 flex-col ${edge}`}>{pane}</div>);
    return reached(
      <div data-beside-open="pane" className="flex h-full min-h-0 min-w-0 flex-1">
        <ResizablePanes defaultLayout={besideLayout.defaultLayout} onLayoutChanged={besideLayout.onLayoutChanged}>
          <ResizablePane id="chat" minSize={`${besideSize.chat}px`}>
            <div className={`flex h-full min-h-0 min-w-0 flex-col pe-6 ${edge}`}>{children}</div>
          </ResizablePane>
          <ResizableHandle label="Resize the pane" withGrip />
          <ResizablePane id="beside" defaultSize={`${besideSize.pane}px`} minSize={`${besideSize.min}px`}>
            <div className={`flex h-full min-h-0 min-w-0 flex-col ps-6 ${edge}`}>{pane}</div>
          </ResizablePane>
        </ResizablePanes>
      </div>,
    );
  }

  if (panel.placement === "fold") {
    return reached(
      <AppFrameCompanion open={sessionId !== null} onOpenChange={() => {}} title={CONTEXT_LABEL} detail={<ContextBody tabs={tabs} body={body} />}>
        {children}
      </AppFrameCompanion>,
    );
  }

  if (!beside) {
    return reached(
      <>
        <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">{children}</div>
        <ContextSheet open={panel.open && sessionId !== null} onOpenChange={panel.setOpen} covers={widthClass === "compact" || short} tabs={tabs} body={body} />
      </>,
    );
  }

  // TH.5: no rail. Open, the panel sits beside the chat; hidden, the chat keeps the centred reading column.
  const followed = open;
  // With the panel folded, a chat keeps to the centred reading column (cw-04, cw-05). A new chat does too, so
  // nothing jumps on the first send (Warpcore 35; Desktop 08, which drew it at the list's edge, goes to Sean to redraw).
  const reading = open ? "" : "mx-auto max-w-(--c-app-frame-reading)";
  return reached(
    <div data-context={state} className="flex h-full min-h-0 min-w-0 flex-1">
      <div className="flex h-full min-h-0 min-w-0 flex-1">
        <ResizablePanes defaultLayout={layout.defaultLayout} onLayoutChanged={layout.onLayoutChanged}>
          <ResizablePane id="chat" minSize={`${sizes.chat}px`}>
            <div className={`flex h-full min-h-0 min-w-0 flex-col ${followed ? "px-6" : ""} ${edge}`}>
              {/* Open, the conversation takes the room left. Otherwise it keeps to the reading column (above). */}
              <div className={`flex h-full min-h-0 w-full min-w-0 flex-col ${reading}`}>{children}</div>
            </div>
          </ResizablePane>
          {open && <ResizableHandle label="Resize context" withGrip />}
          {open && (
            // The conversation's 480 wins over the panel's 560 where both don't fit.
            <ResizablePane id="context" defaultSize={`${sizes.panel}px`} minSize={`${sizes.min}px`} maxSize={`${sizes.max}px`}>
              {/* The 12 after the rule; the panel takes the rest of the pane (its width knob follows the drag). */}
              <div className={`h-full min-h-0 ps-3 [--c-app-frame-context-panel:100%] ${edge}`}>{contextPanel}</div>
            </ResizablePane>
          )}
        </ResizablePanes>
      </div>
    </div>,
  );
}
