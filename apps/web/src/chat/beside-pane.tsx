import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AdaptiveMenu, AdaptiveMenuItem, CodeBlock, EmptyState, FilterChip, FilterChipGroup, FloatButton, IconButton, PageHead, Skeleton } from "@unicron/ui";
import { isTaskActive, type Doc, type TaskView } from "@warpcore/contracts";
import { ArtifactFrame } from "../artifacts/artifact-frame";
import { htmlBlocksIn } from "../artifacts/html-blocks";
import { artifactOrigin } from "../artifacts/origin";
import { DetailChrome } from "../shell/detail-chrome";
import { count, meta, counted } from "../shell/format";
import { navigate, openBeside } from "../shell/navigation";
import { saveFile } from "../shell/save-file";
import { ORB_COPY } from "../tasks/task-status";
import { repoPath, resolutionWords } from "../tasks/task-words";
import { usePolling } from "../tasks/tasks-state";
import { api, ApiFailure } from "./api";
import { openedHere, writingSeq } from "./beside";
import { pagesIn } from "./context-panel/state";
import { useConversation } from "./conversation-state";
import { clock } from "./message-bubble";
import { taskPath, type Beside } from "./route";

// The seams load with the kind that needs them: a page never pulls in the editor.
const TaskDetail = lazy(() => import("../tasks/task-detail").then((m) => ({ default: m.TaskDetail })));
const DocReader = lazy(() => import("../docs/doc-reader").then((m) => ({ default: m.DocReader })));

/**
 * How the pane stands: `pane` beside the conversation (expanded), `column` in the conversation's
 * place (medium width, a fold), `screen` a pushed full screen (a phone), `large` over the window (./file-layer.tsx), `cover` that on a
 * phone (./phone-file.tsx).
 */
export type BesideForm = "pane" | "column" | "screen" | "large" | "cover";

/** What a kind puts in the pane: its head's words and actions, and its body. */
export type Shown =
  | { state: "loading"; word: string }
  | { state: "gone"; word: string }
  | { state: "failed"; word: string; again: () => void }
  | { state: "ready"; overline: string; title: string; actions?: ReactNode; under?: ReactNode; body: ReactNode; /** What `large` says and offers in its one line. */ large?: { kind: string; at?: string; actions?: ReactNode } };

export const GONE = "This isn't here any more.";

/** A block of skeleton the height of a small page: a pane's body on its way. */
export function Loading({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="grid h-(--c-artifact-min-height) w-full">
      <Skeleton />
    </div>
  );
}

/** A read that answered 404 is gone; anything else failed and can be tried again. */
const isGone = (err: unknown) => err instanceof ApiFailure && err.status === 404;

// ——— Page ———

/**
 * A page a reply made: the n-th html block of the message at `seq`. From the loaded messages, from
 * the reply being written, or (a reload, a reply read back past) fetched alone with `?after=<seq − 1>`.
 */
function usePage(sessionId: string, seq: number, n: number, form: BesideForm): Shown {
  const { session, messages, live } = useConversation();
  const pages = useMemo(() => pagesIn(messages), [messages]);
  const loaded = messages.find((m) => m.seq === seq);
  const writing = !loaded && live !== null && live.reply.sessionId === sessionId && seq === writingSeq(session, messages);
  const [fetched, setFetched] = useState<{ seq: number; content: string | null; failed: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const need = !loaded && !writing;
  useEffect(() => {
    if (!need) return;
    let current = true;
    api.messageAt(sessionId, seq).then(
      (message) => current && setFetched({ seq, content: message?.role === "assistant" ? message.content : null, failed: false }),
      (err: unknown) => current && setFetched({ seq, content: null, failed: !isGone(err) }),
    );
    return () => {
      current = false;
    };
  }, [need, sessionId, seq, attempt]);

  const content = loaded ? (loaded.role === "assistant" ? loaded.content : "") : writing ? live!.text : fetched?.seq === seq ? fetched.content : undefined;
  const block = content ? htmlBlocksIn(content)[n - 1] : undefined;
  const host = artifactOrigin() !== null;
  // A finished page shows as a page first (question 9); one still being written shows its code.
  const [view, setView] = useState<"page" | "code">(writing || !host ? "code" : "page");
  const [frameReady, setFrameReady] = useState(false);
  const reasonId = useId();
  useEffect(() => setFrameReady(false), [block?.source, view]);

  if (content === undefined) {
    if (fetched?.seq === seq && fetched.failed) return { state: "failed", word: "Artifact", again: () => setAttempt((a) => a + 1) };
    return { state: "loading", word: "Artifact" };
  }
  if (!block) return { state: "gone", word: "Artifact" };

  // TH.11: the chat's other pages are one press away, in the order the replies made them.
  const at = pages.findIndex((p) => p.at === `${seq}.${n}`);
  const place = at >= 0 && pages.length > 1 ? `${at + 1} of ${pages.length}` : null;
  const paging = place ? (
    <>
      <FloatButton icon="chevron--left" label="Previous page" disabled={at === 0} onClick={() => openBeside("page", pages[at - 1]!.at)} />
      <FloatButton icon="chevron--right" label="Next page" disabled={at === pages.length - 1} onClick={() => openBeside("page", pages[at + 1]!.at)} />
    </>
  ) : undefined;

  const pageOff = writing;
  const chips = host ? (
    <div className="flex flex-col gap-2">
      <FilterChipGroup type="single" label="Show as" value={view} onValueChange={(next) => (next === "page" || next === "code") && setView(next)}>
        <FilterChip value="page" disabled={pageOff} focusableWhenDisabled aria-describedby={pageOff ? reasonId : undefined}>
          Page
        </FilterChip>
        <FilterChip value="code">Code</FilterChip>
      </FilterChipGroup>
      {pageOff && (
        <p id={reasonId} className="type-caption text-muted-foreground">
          The page runs once the reply is written.
        </p>
      )}
    </div>
  ) : null;
  const shownView = pageOff || !host ? "code" : view;
  const cover = form === "cover";
  const big = cover || form === "large";
  // On a phone a control is a finger's size.
  const download = () => saveFile(block.title, "html", block.source);
  const large = (
    <>
      {cover ? <FloatButton size="l" icon="download" label="Download" disabled={writing} onClick={download} /> : <IconButton icon="download" label="Download" disabled={writing} onClick={download} />}
      {host && !pageOff && (
        <AdaptiveMenu title="Page actions" align="end" trigger={cover ? <FloatButton size="l" icon="overflow-menu--horizontal" label="Page actions" /> : <IconButton icon="overflow-menu--horizontal" label="Page actions" />}>
          <AdaptiveMenuItem icon={view === "page" ? "code" : "document"} onSelect={() => setView(view === "page" ? "code" : "page")}>
            {view === "page" ? "See the code" : "See the page"}
          </AdaptiveMenuItem>
        </AdaptiveMenu>
      )}
    </>
  );
  return {
    state: "ready",
    overline: writing ? meta("Artifact", "page", "writing") : meta("Artifact", "page", place),
    title: block.title,
    actions: paging,
    under: big && !pageOff ? undefined : chips,
    large: { kind: "Page", at: loaded?.createdAt, actions: large },
    body:
      shownView === "page" ? (
        <div className={big ? "relative h-full w-full" : "relative w-full"}>
          <ArtifactFrame key={block.source} html={block.source} title={block.title} fill onReady={() => setFrameReady(true)} />
          {!frameReady && (
            <div className="absolute inset-0">
              <Loading label="Loading the page" />
            </div>
          )}
        </div>
      ) : (
        <CodeBlock code={block.source.replace(/\n$/, "")} language="html" label={counted(block.lines, "line")} />
      ),
  };
}

// ——— Canvas or note ———

function useDoc(sessionId: string, id: string, form: BesideForm, actionsAt: HTMLElement | null, onGone?: () => void): Shown {
  const [read, setRead] = useState<{ docs: Doc[] | null; failed: boolean }>({ docs: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    api.docs(sessionId).then(
      (docs) => current && setRead({ docs, failed: false }),
      () => current && setRead({ docs: null, failed: true }),
    );
    return () => {
      current = false;
    };
  }, [sessionId, id, attempt]);
  if (read.failed) return { state: "failed", word: "Doc", again: () => setAttempt((a) => a + 1) };
  if (!read.docs) return { state: "loading", word: "Doc" };
  const doc = read.docs.find((d) => d.id === id);
  if (!doc) return { state: "gone", word: "Doc" };
  return {
    state: "ready",
    overline: meta(doc.kind === "note" ? "Note" : "Canvas", `edited ${clock(doc.updatedAt)}`),
    title: doc.title,
    large: { kind: doc.kind === "note" ? "Note" : "Canvas", at: doc.updatedAt },
    body: (
      <Suspense fallback={<Loading label="Opening" />}>
        <DocReader
          docId={doc.id}
          layout={form === "large" || form === "cover" ? form : "beside"}
          actionsAt={actionsAt}
          onDoc={(next) => setRead((was) => ({ ...was, docs: was.docs?.map((d) => (d.id === next.id ? next : d)) ?? null }))}
          onGone={onGone}
        />
      </Suspense>
    ),
  };
}

// ——— A task ———

function useTask(id: string): { task: TaskView | null; gone: boolean; failed: boolean; again: () => void } {
  const [task, setTask] = useState<TaskView | null>(null);
  const [problem, setProblem] = useState<"gone" | "failed" | null>(null);
  const load = useCallback(() => {
    api.task(id).then(
      (r) => {
        setTask(r.task);
        setProblem(null);
      },
      (err: unknown) => setProblem(isGone(err) ? "gone" : "failed"),
    );
  }, [id]);
  usePolling(load, task && !isTaskActive(task.state) ? 15_000 : 2_500);
  return { task: task?.id === id ? task : null, gone: problem === "gone", failed: problem === "failed" && !task, again: load };
}

/** `Task · Running`: a task's state in one word; thinking and working are both running. */
const taskWord = (task: TaskView) => (task.stopping ? "Stopping" : task.state === "thinking" || task.state === "working" ? "Running" : ORB_COPY[task.state]);

function useTaskShown(id: string): Shown {
  const { task, gone, failed, again } = useTask(id);
  if (gone) return { state: "gone", word: "Work" };
  if (failed) return { state: "failed", word: "Work", again };
  if (!task) return { state: "loading", word: "Work" };
  return {
    state: "ready",
    // The detail beside a chat has no head of its own, so the pane's says where the task works too.
    overline: meta("Work", taskWord(task), resolutionWords(task), task.repo && repoPath(task.repo.remote), task.repo?.baseRef),
    title: task.title,
    large: { kind: "Work", at: task.updatedAt, actions: <IconButton icon="launch" label="Open in Board" onClick={() => navigate(taskPath(id))} /> },
    actions: <FloatButton icon="launch" label="Open in Board" onClick={() => navigate(taskPath(id))} />,
    body: (
      <Suspense fallback={<Loading label="Opening" />}>
        <TaskDetail taskId={id} layout="beside" />
      </Suspense>
    ),
  };
}

export function useShown(sessionId: string, beside: Beside, form: BesideForm, actionsAt: HTMLElement | null = null, onGone?: () => void): Shown {
  // One hook per kind, each always called with the same kind: the pane is keyed by what it shows.
  switch (beside.kind) {
    case "page":
      return usePage(sessionId, beside.seq, beside.n, form);
    case "canvas":
    case "note":
      return useDoc(sessionId, beside.id, form, actionsAt, onGone);
    // Changes are the panel's: an address from before is sent there (./context-panel/workspace.tsx). A thread's own are ./file-layer.tsx's.
    case "diff":
      return { state: "loading", word: "Changes" };
    case "task":
      return useTaskShown(beside.id);
  }
}

// ——— The pane ———

type PaneProps = {
  sessionId: string;
  beside: Beside;
  form: BesideForm;
  maximized: boolean;
  onMaximize: (maximized: boolean) => void;
  onClose: () => void;
};

/**
 * One thing a chat made, open next to the chat (Warpcore U-10, chat workspace 06; phone M3): a page,
 * a canvas or note, a task. A `complementary` region named by its title. The head
 * stays and the body scrolls. Escape closes it while focus is inside, and focus starts on its title.
 */
export function BesidePane({ sessionId, beside, form, maximized, onMaximize, onClose }: PaneProps) {
  const shown = useShown(sessionId, beside, form);
  const region = useRef<HTMLElement>(null);
  const title = shown.state === "ready" ? shown.title : shown.word;

  // Focus moves to the pane's title when it's opened from a card or a row.
  const titled = shown.state === "ready";
  const [focusOnTitle] = useState(() => openedHere(beside));
  useEffect(() => {
    if (!titled || !focusOnTitle) return;
    const heading = region.current?.querySelector<HTMLElement>("h1");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, [titled, focusOnTitle]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    // Only from inside the pane itself: a dialog it opened sits in a portal and has its own Escape.
    if (event.key !== "Escape" || event.defaultPrevented || !(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
    event.preventDefault();
    onClose();
  };

  // A doc and a task scroll under a head or over a foot of their own, at the pane's full width.
  const scrollsItself = shown.state === "ready" && (beside.kind !== "page");

  const close = <FloatButton icon="close" label="Close" tooltip={false} onClick={onClose} />;
  const empty =
    shown.state === "gone" ? (
      <EmptyState title={GONE} actionLabel="Close" onAction={onClose} />
    ) : shown.state === "failed" ? (
 <EmptyState tone="critical" title="This couldn't be loaded" body="Check your connection, then try again." actionLabel="Try again" onAction={shown.again} />
    ) : shown.state === "loading" ? (
      <Loading label="Opening" />
    ) : null;

  if (form === "screen") {
    return (
      <section ref={region} aria-label={title} role="complementary" data-beside={beside.kind} data-form={form} onKeyDown={onKeyDown} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <DetailChrome title={shown.state === "ready" ? shown.title : undefined} leading={close} />
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pt-2 pb-6 fade-y">
          {shown.state === "ready" ? (
            <>
              <div className="flex flex-col gap-3">
                <h1 className="sr-only">{shown.title}</h1>
                <p className="type-overline text-muted-foreground">{shown.overline}</p>
                {shown.under}
              </div>
              {shown.body}
            </>
          ) : (
            empty
          )}
        </div>
      </section>
    );
  }

  return (
    <section ref={region} aria-label={title} role="complementary" data-beside={beside.kind} data-form={form} onKeyDown={onKeyDown} className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-4 px-3 pt-10 pb-4">
        <PageHead
          size="xs"
          overline={shown.state === "ready" ? shown.overline : undefined}
          title={title}
          actions={
            <>
              {shown.state === "ready" && shown.actions}
              {form === "pane" && (
                <FloatButton icon={maximized ? "minimize" : "maximize"} label={maximized ? "Minimize" : "Maximize"} aria-pressed={maximized} onClick={() => onMaximize(!maximized)} />
              )}
              {close}
            </>
          }
        />
        {shown.state === "ready" && shown.under}
      </div>
      <div data-beside-body="" className={`flex min-h-0 flex-1 flex-col ${scrollsItself ? "" : "overflow-y-auto px-3 pb-6 fade-y"}`}>
        {shown.state === "ready" ? shown.body : empty}
      </div>
    </section>
  );
}
