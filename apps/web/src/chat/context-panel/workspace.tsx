import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AppFrameCompanion,
  ContextPanel,
  IconButton,
  ResizableHandle,
  ResizablePane,
  ResizablePanes,
  useResizablePaneRef,
  useResizablePanesLayout,
  useViewport,
  type ContextPanelState,
  type ContextPanelTab,
} from "@unicron/ui";
import { isTaskActive, type Doc, type TaskView } from "@warpcore/contracts";
import { refocusSoon, refocusWhenBack } from "../../shell/focus";
import { counted } from "../../shell/format";
import { besideKey, closeBeside, useShownBeside } from "../beside";
import { sessionPath, type Beside } from "../route";
import { useConversation } from "../conversation-state";
import { UNTITLED_CHAT } from "../title";
import { chatPlace, PANEL_LABEL, useContextControls, useConversationPanel } from "../panel-state";
import { useChanges, useChatDocs, useChatTasks } from "./data";
import { PanelSlotsProvider, usePanelParts, type PanelSlots } from "./slots";
import { changesOf, filesInDiff, shownTabFor, tabsFor, type ContextTab } from "./state";
import type { CodeAt } from "../../code/code-button";
import { navigate, onSamePlace, stepOut, useCameFrom, useRoute } from "../../shell/navigation";
import { onThisComputer, useProjects } from "../../shell/projects";
import { useViewer } from "../../shell/status";
import { repoPath } from "../../tasks/task-words";

// The tabs' bodies load when the panel first shows one, not with the chat: the panel starts as the rail.
const ChangesTab = lazy(() => import("./changes-tab").then((m) => ({ default: m.ChangesTab })));
const FilesTab = lazy(() => import("./files-tab").then((m) => ({ default: m.FilesTab })));
const ArtifactsTab = lazy(() => import("./artifacts-tab").then((m) => ({ default: m.ArtifactsTab })));
const AboutTab = lazy(() => import("./about-tab").then((m) => ({ default: m.AboutTab })));
const ProjectThreads = lazy(() => import("../../projects/project-threads").then((m) => ({ default: m.ProjectThreads })));
const AboutProject = lazy(() => import("../../projects/about-project").then((m) => ({ default: m.AboutProject })));
// Only on this computer, and only in a project's own chat.
const CodeMode = lazy(() => import("../../code/code-mode").then((m) => ({ default: m.CodeMode })));
const CodeButton = lazy(() => import("../../code/code-button").then((m) => ({ default: m.CodeButton })));
// Only where there's no room for the panel beside the chat, so a laptop's first load leaves it out.
const ContextSheet = lazy(() => import("../context-sheet").then((m) => ({ default: m.ContextSheet })));
const ContextBody = lazy(() => import("../context-sheet").then((m) => ({ default: m.ContextBody })));
// The pane beside the chat loads when something first opens in it (U-10).
// One of the project's threads, in the panel. It loads with the first one opened.
const ThreadPane = lazy(() => import("./thread-pane").then((m) => ({ default: m.ThreadPane })));
const PhoneFile = lazy(() => import("../phone-file").then((m) => ({ default: m.PhoneFile })));
const BesidePane = lazy(() => import("../beside-pane").then((m) => ({ default: m.BesidePane })));

/**
 * What the chat's context holds, for the places that point into it without showing it: the phone's
 * Chat sheet (its rows and counts) and the chat context strip. `openOn` shows the context on a tab:
 * the panel beside the chat, or the sheet.
 */
export type ContextReach = {
  tabs: ContextPanelTab[];
  /** This chat's canvases and notes: what the strip calls artifacts. */
  artifacts: { title: string; at: string }[] | null;
  openOn: (tab: ContextTab) => void;
};
const ContextReachContext = createContext<ContextReach>({ tabs: [], artifacts: null, openOn: () => {} });
export const useContextReach = () => useContext(ContextReachContext);

const TAB_WORDS: Record<ContextTab, { label: string; icon: ContextPanelTab["icon"] }> = {
  changes: { label: "Changes", icon: "compare" },
  threads: { label: "Threads", icon: "task" },
  files: { label: "Files", icon: "document" },
  artifacts: { label: "Artifacts", icon: "code" },
  about: { label: "About", icon: "information" },
};

/** Where focus goes once a control of the panel has swapped it for another form. */
export const FOCUS = {
  /** The open panel's chosen tab. */
  tab: () => document.querySelector<HTMLElement>('[data-slot="context-panel"][data-state="open"] [role="tab"][aria-selected="true"]'),
  /** TH.5: the title row's Show panel, once the panel is hidden. */
  expand: () => document.querySelector<HTMLElement>('[data-slot="title-row-panel-toggle"]'),
  /** The chat head's Show panel. */
  show: () => document.querySelector<HTMLElement>("[data-show-context]"),
};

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
/** The panel's width while a thread is open in it: room for its messages, not a list's. */
const THREAD_REM = 37.5;

/** The panel's widths: 360 by default (the 2.0 Right Panel), 320 to 560 (the knobs); the chat keeps 480 and its 24 before it. */
function paneSizes() {
  const step = knob("--spacing", 0.25);
  return {
    panel: knob("--c-app-frame-context-panel", 25),
    min: knob("--c-app-frame-context-panel-min", 20),
    max: knob("--c-app-frame-context-panel-max", 35),
    chat: CHAT_MIN_REM * knob("--warpcore-no-such-knob", 1) + 6 * step,
    thread: THREAD_REM * knob("--warpcore-no-such-knob", 1),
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

/** What every form of the panel shows: this chat's tabs, and the chosen one's body. */
function useContextContent(sessionId: string | null, showing: boolean, besideShown: string | null) {
  const panel = { ...useConversationPanel(), ...useContextControls() };
  const { session, sessions, repo } = useConversation();
  const { tasks } = useChatTasks();
  // Read again when the pane beside the chat closes: what it showed may have changed or been made there.
  const docs = useChatDocs(sessionId, `${panel.tab}:${panel.state}:${showing}:${besideShown}`);
  const projectId = session?.projectId ?? null;
  const route = useRoute();
  const place = chatPlace(session);
  const here = onThisComputer(useViewer());
  const project = useProjects(sessions).find((it) => it.id === projectId);

  // The work whose changes show. It stays while the agent has another go at it.
  const kept = useRef<string | null>(null);
  const work = changesOf(tasks ?? [], panel.changes.taskId, kept.current);
  useEffect(() => {
    kept.current = work?.id ?? null;
  }, [work?.id]);
  const changes = useChanges(work, showing);
  const files = work?.waiting?.kind === "proposal" ? work.waiting.files.length : changes?.diff ? filesInDiff(changes.diff).length : 0;

  const values = tabsFor(place, work !== null);
  const value = shownTabFor(panel.tab, values);
  const tabs = values.map((it): ContextPanelTab => ({ value: it, ...TAB_WORDS[it], count: it === "changes" && files > 0 ? files : undefined }));
  // A sheet steps aside when a row takes the person somewhere else.
  const leave = panel.placement === "sheet" ? () => panel.setOpen(false) : undefined;
  const body =
    sessionId === null || session === null ? null : (
      <Suspense fallback={null}>
        {value === "threads" && projectId ? (
          <ProjectThreads projectId={projectId} route={route} inPanel />
        ) : value === "changes" && changes ? (
          <ChangesTab key={changes.task.id} changes={changes} />
        ) : value === "files" ? (
          <FilesTab key={sessionId} sessionId={sessionId} repo={repo?.remote ?? null} changes={changes} />
        ) : value === "artifacts" ? (
          <ArtifactsTab sessionId={sessionId} onLeave={leave} />
        ) : place === "project" && projectId ? (
          <AboutProject projectId={projectId} />
        ) : (
          <AboutTab session={session} />
        )}
      </Suspense>
    );
  // Changes that wait open in the copy they're in. With none, a project's own chat opens the person's folder.
  const going = (it: TaskView) => it.waiting?.kind === "proposal" || isTaskActive(it.state);
  const under = work && work.repo && going(work) ? work : null;
  const folder = place === "project" ? (repo?.remote ?? project?.defaultRepo ?? null) : null;
  const code: CodeAt | null = !here ? null : under ? { remote: under.repo!.remote, task: under.id, title: session?.title ?? undefined, busy: under.waiting?.kind !== "proposal" } : folder ? { remote: folder } : null;
  const detail = value === "changes" && files > 0 ? counted(files, "file") : value === "files" && repo ? repoPath(repo.remote) : undefined;
  const artifacts = useMemo(() => (docs === null ? null : docs.map((doc: Doc) => ({ title: doc.title, at: doc.updatedAt }))), [docs]);
  /** A copy goes once its work is sent or discarded. */
  const gone = (task: string) => tasks?.some((it) => it.id === task && !going(it)) ?? false;
  return { tabs, value, body, detail, artifacts, code, gone };
}

/**
 * The project's thread open in the panel, if one is (`?thread=`). Only beside the project's own chat, and only where the
 * panel stands beside it: anywhere else the thread has the whole screen, at its own address.
 */
function useThreadShown(): { id: string | null; beside: Beside | null; back: () => void } {
  const route = useRoute();
  const { session } = useConversation();
  const { placement } = useConversationPanel();
  const { ask, setTab } = useContextControls();
  const at = route.kind === "session" ? route : null;
  const asked = at?.thread ?? null;
  const known = session !== null && session.id === at?.id;
  const fits = placement === "beside" && known && session.kind === "project_chat";
  const alone = asked !== null && !fits && (placement !== "beside" || known) ? sessionPath(asked, at?.beside) : null;
  useEffect(() => {
    if (alone) navigate(alone, { replace: true });
  }, [alone]);
  const id = asked !== null && fits ? asked : null;
  useEffect(() => {
    if (!id) return;
    const show = () => {
      setTab("threads");
      ask("show");
    };
    show();
    // Its link pressed again, with the panel hidden or on another tab.
    return onSamePlace(show);
  }, [ask, id, setTab]);
  const project = at?.id ?? null;
  const back = useCallback(() => project && stepOut(sessionPath(project)), [project]);
  // Back by any way: the list is as it was left, with focus on the thread's row.
  const was = useRef(id);
  useEffect(() => {
    const left = was.current;
    was.current = id;
    if (left && !id) refocusWhenBack(() => document.querySelector<HTMLElement>(`[data-slot="project-threads"] a[href$="thread=${left}"]`));
  }, [id]);
  return { id, beside: id ? (at?.beside ?? null) : null, back };
}

/**
 * The chat workspace around a conversation (Warpcore U-09, chat workspace 01, 04 and 05): the
 * conversation, then its context panel.
 *
 * - Expanded: beside the chat, open (resizable: about a third for a list, half for changes) or hidden.
 *   The state is kept on the device. Open, the conversation takes the room left; otherwise it keeps to
 *   the reading column. Full screen, the panel has the conversation's room too.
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
  const thread = useThreadShown();
  const besideRoute = useShownBeside(sessionId);
  // Changes stood in the pane once: an address from then opens them in the panel.
  const oldChanges = besideRoute?.kind === "diff" ? besideRoute.id : null;
  const { showChanges } = panel;
  // Until they're closed, the way back from changes opened from another place (Review on Home) is to that place.
  const from = useCameFrom();
  const [arrived, setArrived] = useState<string | null>(null);
  useEffect(() => {
    if (!oldChanges) return;
    showChanges(oldChanges);
    setArrived(sessionId);
  }, [oldChanges, sessionId, showChanges]);
  const shownBeside = oldChanges ? null : besideRoute;
  const shownKey = shownBeside ? besideKey(shownBeside) : null;
  const { tabs, value, body, detail, artifacts, code, gone } = useContextContent(sessionId, showing, shownKey);
  // This chat's tasks, read again as the pane closes: a task made or decided there shows in the panel at once.
  const { reload: reloadTasks } = useChatTasks();
  // Back from code mode: what was saved there joins the changes within a moment.
  const readAgain = useCallback(() => void setTimeout(reloadTasks, 2_500), [reloadTasks]);
  const hadBeside = useRef(shownKey);
  useEffect(() => {
    if (hadBeside.current !== null && shownKey === null) reloadTasks();
    hadBeside.current = shownKey;
  }, [reloadTasks, shownKey]);
  // Code mode stays on what it opened, whatever the chat starts meanwhile, until that work ends or the chat changes.
  const [coding, setCoding] = useState<{ at: CodeAt; chat: string | null; shown: boolean } | null>(null);
  const inCode = coding && coding.chat === sessionId && !(coding.at.task && gone(coding.at.task)) ? coding : null;
  const leaveCode = useCallback(() => {
    setCoding((now) => (now?.shown ? { ...now, shown: false } : now));
    readAgain();
  }, [readAgain]);
  // The chat beside the code can point at something in the app: a file's changes, a doc. It's there, so go there.
  const { n: asked } = panel.changes;
  useEffect(() => setCoding((now) => (now?.shown ? { ...now, shown: false } : now)), [asked, shownKey]);
  const { setTab, setOpen, placement, ask } = panel;
  const openOn = useCallback(
    (tab: ContextTab) => {
      setTab(tab);
      leaveCode();
      if (placement === "beside") {
        ask("show");
        refocusSoon(FOCUS.tab);
      } else if (placement === "sheet") setOpen(true);
    },
    [ask, leaveCode, placement, setOpen, setTab],
  );
  const reach = useMemo<ContextReach>(() => ({ tabs, artifacts, openOn }), [artifacts, openOn, tabs]);
  const [sizes] = useState(paneSizes);
  const open = state === "open";
  // Off a phone the chat's column runs the frame's full height (ChatSection), so the rules, the panel's ground and
  // each scroll bar reach its edges. The content keeps its place: 32 above (inside each scroller), 24 below.
  const full = !(widthClass === "compact" || short);
  const foot = full ? "pb-6" : "";

  // Code needs more room than a list, so each keeps its own width.
  const wide = value === "changes";
  const inThread = thread.id !== null && value === "threads";
  const room = inThread ? "thread" : wide ? "changes" : "context";
  const layout = useResizablePanesLayout({ id: `warpcore.${room}`, panelIds: open ? ["chat", "context"] : ["chat"] });
  const pane = useResizablePaneRef();
  const kept = layout.defaultLayout?.context;
  const width = kept !== undefined ? `${kept}%` : inThread ? `${sizes.thread}px` : wide ? "50%" : `${sizes.panel}px`;
  const drawnFor = useRef(room);
  useEffect(() => {
    if (drawnFor.current === room) return;
    drawnFor.current = room;
    // A frame on: the pane still has the last tab's limits until then, and would stop at them.
    const next = requestAnimationFrame(() => pane.current?.resize(width));
    return () => cancelAnimationFrame(next);
    // Only the switch: a width saved meanwhile must not call it off.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pane, room]);

  // Phone and short screen: the panel is the whole screen. Medium: a sheet from the side. A fold: its far half.
  const covers = widthClass === "compact" || short;
  const fullScreen = open && panel.full && !shownBeside;
  const { slots, head, toolbar, foot: panelFoot } = usePanelParts(beside ? (fullScreen ? "full" : "beside") : placement === "sheet" && covers ? "phone" : "sheet");
  const { full: askedFull, setFull } = panel;
  useEffect(() => {
    if (askedFull && !open) setFull(false);
  }, [askedFull, open, setFull]);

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

  const contextPanel = (
    <PanelSlotsProvider value={slots}>
      <ContextPanel
        label={PANEL_LABEL}
        state={state}
        onStateChange={onPanelState}
        tabs={tabs}
        value={value}
        onValueChange={(next) => panel.setTab(next as ContextTab)}
        // The title row's toggle shows and hides it (TH.5): one way, so no collapse button of its own.
        collapsible={false}
        actions={
          <>
            {code ? (
              <Suspense fallback={null}>
                <CodeButton
                  key={code.task ?? code.remote}
                  {...code}
                  kept={inCode !== null}
                  onOpen={() => {
                    // Full screen has no chat in it, and code mode shows the chat.
                    setFull(false);
                    // Work that's going on can't be opened yet, so it's back to what was open.
                    setCoding({ at: (code.busy && inCode?.at) || code, chat: sessionId, shown: true });
                  }}
                />
              </Suspense>
            ) : null}
            <IconButton icon={fullScreen ? "minimize" : "maximize"} size="icon-sm" label={fullScreen ? "Exit full screen" : "Full screen"} onClick={() => setFull(!fullScreen)} />
          </>
        }
        toolbar={toolbar}
        foot={panelFoot}
        flush={wide || inThread}
      >
        {value !== "threads" ? (
          body
        ) : (
          <div className="relative h-full min-h-0">
            {/* Under an open thread its list stays as it was left, for Back. */}
            <div inert={inThread} className={inThread ? "invisible absolute inset-0 px-4 pt-2" : "h-full min-h-0"}>
              {body}
            </div>
            {thread.id && sessionId && (
              <Suspense fallback={null}>
                <ThreadPane id={thread.id} project={sessionId} beside={thread.beside} onBack={thread.back} />
              </Suspense>
            )}
          </div>
        )}
      </ContextPanel>
    </PanelSlotsProvider>
  );
  const elsewhere = { tabs, value, body, detail, head, toolbar, foot: panelFoot };

  const reached = (node: ReactNode) => (
    <ContextReachContext.Provider value={reach}>
      {node}
      {inCode ? (
        <Suspense fallback={null}>
          <CodeMode key={inCode.at.task ?? inCode.at.remote} at={inCode.at} shown={inCode.shown} onLeave={leaveCode} onGone={() => setCoding(null)} />
        </Suspense>
      ) : null}
    </ContextReachContext.Provider>
  );

  if (shownBeside && sessionId !== null && shownKey !== null) {
    const phone = widthClass === "compact" || short;
    const form = phone ? "screen" : panel.placement === "beside" ? "pane" : "column";
    const pane = (
      <Suspense fallback={null}>
        {phone && shownBeside.kind !== "task" ? (
          <PhoneFile sessionId={sessionId} beside={shownBeside} onClose={() => closeBeside(sessionId, shownBeside)} />
        ) : (
          <BesidePane
            key={shownKey}
            sessionId={sessionId}
            beside={shownBeside}
            form={form}
            maximized={maximized}
            onMaximize={(on) => setMaximizedFor(on ? shownKey : null)}
            onClose={() => closeBeside(sessionId, shownBeside)}
          />
        )}
      </Suspense>
    );
    // A phone's pushed screen, or the whole column at medium width: the pane in the conversation's place.
    if (form !== "pane" || maximized) return reached(<div data-beside-open={form} className="flex h-full min-h-0 min-w-0 flex-1 flex-col">{pane}</div>);
    return reached(
      <div data-beside-open="pane" className="flex h-full min-h-0 min-w-0 flex-1">
        <ResizablePanes defaultLayout={besideLayout.defaultLayout} onLayoutChanged={besideLayout.onLayoutChanged}>
          <ResizablePane id="chat" minSize={`${besideSize.chat}px`}>
            <div className={`flex h-full min-h-0 min-w-0 flex-col [--page-gutter:--spacing(6)] ${foot}`}>{children}</div>
          </ResizablePane>
          <ResizableHandle label="Resize the pane" withGrip />
          <ResizablePane id="beside" defaultSize={`${besideSize.pane}px`} minSize={`${besideSize.min}px`}>
            <div className="flex h-full min-h-0 min-w-0 flex-col ps-3">{pane}</div>
          </ResizablePane>
        </ResizablePanes>
      </div>,
    );
  }

  if (fullScreen) {
    return reached(
      <div
        data-context="full"
        className="flex h-full min-h-0 min-w-0 flex-1 flex-col pt-1 [--c-app-frame-context-panel:100%]"
        onKeyDown={(event) => {
          // From inside the panel itself: a menu or a dialog it opened has its own Escape.
          if (event.key !== "Escape" || event.defaultPrevented || !(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
          event.preventDefault();
          setFull(false);
        }}
      >
        {contextPanel}
      </div>,
    );
  }

  if (panel.placement === "fold") {
    return reached(
      <AppFrameCompanion open={sessionId !== null} onOpenChange={() => {}} title={PANEL_LABEL} detail={<PanelSlotsProvider value={slots}><Suspense fallback={null}><ContextBody {...elsewhere} /></Suspense></PanelSlotsProvider>}>
        {children}
      </AppFrameCompanion>,
    );
  }

  if (!beside) {
    return reached(
      <>
        <div className={`flex h-full min-h-0 min-w-0 flex-1 flex-col ${full ? `[--page-measure:var(--c-app-frame-reading)] ${foot}` : ""}`}>{children}</div>
        <PanelSlotsProvider value={slots}>
          <Suspense fallback={null}>
            <ContextSheet open={panel.open && sessionId !== null} onOpenChange={panel.setOpen} covers={covers} from={covers && arrived === sessionId ? from : null} onClosed={() => setArrived(null)} chat={session?.title ?? UNTITLED_CHAT} {...elsewhere} />
          </Suspense>
        </PanelSlotsProvider>
      </>,
    );
  }

  // TH.5: no rail. Open, the panel sits beside the chat; hidden, the chat keeps the centred reading column.
  // With the panel folded, a chat keeps to the centred reading column (cw-04, cw-05). A new chat does too, so
  // nothing jumps on the first send (Warpcore 35; Desktop 08, which drew it at the list's edge, goes to Sean to redraw).
  // Each part of the chat keeps to it (`MEASURE`), so the messages scroll at the column's full width.
  const reading = open ? "[--page-gutter:--spacing(6)]" : "[--page-measure:var(--c-app-frame-reading)]";
  return reached(
    <div data-context={state} className="flex h-full min-h-0 min-w-0 flex-1">
      <div className="flex h-full min-h-0 min-w-0 flex-1">
        <ResizablePanes defaultLayout={layout.defaultLayout} onLayoutChanged={layout.onLayoutChanged}>
          <ResizablePane id="chat" minSize={`${sizes.chat}px`}>
            <div className={`flex h-full min-h-0 min-w-0 flex-col ${reading} ${foot}`}>{children}</div>
          </ResizablePane>
          {open && <ResizableHandle label="Resize the panel" withGrip />}
          {open && (
            // The conversation's 480 wins where both don't fit.
            <ResizablePane id="context" panelRef={pane} defaultSize={width} minSize={`${sizes.min}px`} maxSize={room !== "context" ? undefined : `${sizes.max}px`}>
              {/* Edge to edge, as the drawings have it: its tabs right under the title row, its code up to the rule. */}
              <div className="h-full min-h-0 pt-1 [--c-app-frame-context-panel:100%]">{contextPanel}</div>
            </ResizablePane>
          )}
        </ResizablePanes>
      </div>
    </div>,
  );
}
