import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AdaptiveMenu, AdaptiveMenuItem, AppFramePageHead, Banner, Button, buttonVariants, CodeBlock, Collapsible, CollapsibleContent, CollapsibleTrigger, EmptyState, FieldRow, FloatButton, Icon, ListRow, LogRow, SectionHeader, StatusOrb, useAppFrame, type StatusOrbState } from "@unicron/ui";
import { isTaskActive, isTaskEnded, type TaskTraceEntry, type TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { sessionPath, TASKS_PATH } from "../chat/route";
import { DetailChrome } from "../shell/detail-chrome";
import { useClaimPrimary } from "../shell/primary";
import { meta, runMinutes } from "../shell/format";
import { useNow } from "../shell/needs-you";
import { goBack, navigate, openBeside } from "../shell/navigation";
import { RunsWith } from "./runs-with";
import { GamingBadge } from "./gaming-mark";
import { TaskBlockHostProvider, TaskNeedsYouBlock, wordsFor } from "./task-block";
import { TaskPlan } from "./task-plan";
import { Changes, savePatch } from "./task-review";
import { ORB_COPY, SpendBar, spendWords } from "./task-status";
import { cantRun, forgetTask, usePolling, useNeedsYou } from "./tasks-state";
import { DeleteTaskAsk } from "./task-cancel";
import { activityOf, TERMINAL_LINES, terminalOf, traceOf, type TraceMark, type TraceStep } from "./trace";

// The form loads when "New task from this one" is first pressed.
const NewTaskLayer = lazy(() => import("./new-task").then((m) => ({ default: m.NewTaskLayer })));

export { headOverline, repoPath, resolutionWords, stateWord } from "./task-words";
import { headOverline, stateWord } from "./task-words";

/**
 * What was asked, beyond the title: the instructions without their first line when it is the title,
 * and without the lines that are already the plan's steps. Null when nothing is left.
 */
export function askedBeyond(task: Pick<TaskView, "title" | "instructions" | "plan">): string | null {
  const lines = task.instructions.split("\n");
  if (lines[0]?.trim() === task.title.trim()) lines.shift();
  const steps = new Set(task.plan.map((step) => step.trim()));
  const rest = lines.filter((line) => !steps.has(line.trim().replace(/^[-*]\s+/, "")));
  const text = rest.join("\n").trim();
  return text || null;
}

const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
/** A log's time: `14:06`. */
export const logTime = (at: number) => clock.format(at);

export type StepStatus = { word?: string; live: boolean; /** The Status Mark the row leads with, in place of a number. */ orb: StatusOrbState };

/**
 * Each plan step's status from the trace: Done, Running (live), Needs you, Failed, Stopped, or Next
 * for the first not begun. Once the task has ended, a step that never began says Not run.
 */
export function stepStatuses(plan: string[], steps: TraceStep[], task: Pick<TaskView, "state">): StepStatus[] {
  const last = new Map<number, TraceStep>();
  for (const step of steps) last.set(step.step, step);
  const ended = isTaskEnded(task.state);
  let next = !ended;
  return plan.map((_, at) => {
    const step = last.get(at);
    if (!step) {
      if (ended) return { word: "Not run", live: false, orb: "idle" };
      if (!next) return { live: false, orb: "idle" };
      next = false;
      return { word: "Next", live: false, orb: "queued" };
    }
    switch (step.state) {
      case "done":
        return { word: "Done", live: false, orb: "done" };
      case "failed":
        return { word: "Failed", live: false, orb: "failed" };
      case "stopped":
        return { word: "Stopped", live: false, orb: "stopped" };
      case "needs_you":
        return { word: "Needs you", live: false, orb: "needs-you" };
      case "working":
        return isTaskActive(task.state) ? { word: "Running", live: true, orb: "working" } : { word: stateWordOf(task.state), live: false, orb: "stopped" };
    }
  });
}
const stateWordOf = (state: TaskView["state"]) => ORB_COPY[state];

/** What was asked: three lines, then Show all. */
function Asked({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const long = text.split("\n").length > 3 || text.length > 240;
  return (
    <div data-part="asked" className="flex flex-col items-start gap-2">
      <p className={`type-body whitespace-pre-wrap wrap-anywhere text-support-foreground ${all ? "" : "line-clamp-3"}`}>{text}</p>
      {long && (
        <Button variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? "Show less" : "Show all"}
        </Button>
      )}
    </div>
  );
}

/** One step's trace, under its row: the summary, the files, the last command line, and the marks after it. */
function StepTrace({ id, steps, marks }: { id: string; steps: TraceStep[]; marks: TraceMark[] }) {
  const ids = new Set(steps.map((step) => step.id));
  const after = marks.filter((mark) => mark.afterStep !== null && ids.has(mark.afterStep));
  const step = steps.at(-1);
  const empty = !step?.detail && !step?.notes?.length && after.length === 0;
  return (
    <div id={id} data-step-trace className="flex flex-col gap-2 pe-4 pb-4 ps-14">
      {empty && <p className="type-caption text-muted-foreground">Nothing recorded yet.</p>}
      {step?.detail && <p className="type-body whitespace-pre-wrap wrap-anywhere">{step.detail}</p>}
      {step?.notes?.map((note, n) => (
        <p key={n} className="flex items-start gap-2 type-meta text-muted-foreground">
          <Icon name={note.icon} size="sm" />
          <span className="min-w-0 wrap-anywhere">{note.text}</span>
        </p>
      ))}
      {after.length > 0 && (
        <ol aria-label="Between steps" className="flex flex-col">
          {after.map((mark) => (
            <LogRow key={mark.id} render={<li />} time={logTime(mark.at)} dateTime={new Date(mark.at).toISOString()}>
              {mark.text}
            </LogRow>
          ))}
        </ol>
      )}
    </div>
  );
}

/** The plan, a row per step with its real number; a row opens its trace under it. */
function StepsPart({ task, steps, marks, inset }: { task: TaskView; steps: TraceStep[]; marks: TraceMark[]; inset: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  const statuses = stepStatuses(task.plan, steps, task);
  return (
    <section aria-label="Steps" data-part="steps" className="flex flex-col">
      <SectionHeader title="Steps" level={3} inset={inset} />
      <ol className={inset ? "mx-4 row-group" : "row-group"}>
        {task.plan.map((planned, at) => {
          const status = statuses[at]!;
          // The engine's own name for a step it began; the plan's words for the rest, with a capital like the engine's.
          const title = steps.filter((step) => step.step === at).at(-1)?.title ?? planned.charAt(0).toUpperCase() + planned.slice(1);
          const shown = open === at;
          const traceId = `${task.id}-step-${at}`;
          return (
            <li key={at} data-step={at + 1}>
              <ListRow
                // A state mark leads, not a number (Unicron visual QA: no numbered rows); the list stays an <ol>.
                leading={<StatusOrb state={status.orb} size="sm" tooltip={false} aria-hidden />}
                title={title}
                status={status.word}
                onClick={() => setOpen(shown ? null : at)}
                mainRender={<span aria-expanded={shown} aria-controls={shown ? traceId : undefined} />}
              />
              {shown && (
                <StepTrace
                  id={traceId}
                  steps={steps.filter((step) => step.step === at)}
                  marks={marks}
                />
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const ACTIVITY_SHOWN = 6;

/** The run's activity log, oldest first: the newest six, then Show all. */
function ActivityPart({ trace, inset }: { trace: TaskTraceEntry[]; inset: boolean }) {
  const lines = useMemo(() => activityOf(trace), [trace]);
  const [all, setAll] = useState(false);
  if (lines.length === 0) return null;
  const shown = all ? lines : lines.slice(-ACTIVITY_SHOWN);
  return (
    <section aria-label="Activity" data-part="activity" className="flex flex-col">
      <SectionHeader
        title="Activity"
        level={3}
        inset={inset}
        action={
          lines.length > ACTIVITY_SHOWN ? (
            <Button variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll((v) => !v)}>
              {all ? "Show less" : "Show all"}
            </Button>
          ) : undefined
        }
      />
      {/* A log is one block, not rows: a card without dividers, so it reads as one thing (pnpm structure). */}
      <ol className={`flex flex-col rounded-xl bg-surface-sunken px-4 py-2 ${inset ? "mx-4" : ""}`}>
        {shown.map((line) => (
          <LogRow key={line.id} render={<li />} time={logTime(line.at)} dateTime={new Date(line.at).toISOString()}>
            {line.text}
          </LogRow>
        ))}
      </ol>
    </section>
  );
}

/** What the run's commands printed, folded: one quiet line that opens to the read-only log. */
function TerminalPart({ trace, inset }: { trace: TaskTraceEntry[]; inset: boolean }) {
  const { text, cut } = useMemo(() => terminalOf(trace), [trace]);
  if (!text) return null;
  return (
    <section aria-label="Terminal" data-part="terminal" className={`flex flex-col ${inset ? "px-4" : ""}`}>
      <Collapsible>
        <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>
          <Icon name="terminal" data-icon="inline-start" />
          Terminal
        </CollapsibleTrigger>
        <CollapsibleContent>
          {cut > 0 && <p className="type-caption text-text-secondary">{`The newest ${TERMINAL_LINES} lines; ${cut.toLocaleString("en-US")} earlier ones are left out.`}</p>}
          <CodeBlock code={text} label="Terminal" codeLabel="What the task's commands printed" />
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}

/**
 * The run as one row (Mobile 10): `Running · 4 min`, `$0.42 of $2.00 · step 3 of 4`, one bar for its steps. Minutes in
 * words and one bar, never a mono clock or dashed cells (visual QA, 2026-11-29: gap T5). Live colour only while it runs.
 */
function RunRow({ task, elapsed, inset }: { task: TaskView; elapsed: number | null; inset: boolean }) {
  const running = isTaskActive(task.state) && !task.stopping;
  const title = task.state === "queued" ? "Queued" : `${task.stopping ? "Stopping" : running ? "Running" : stateWord(task)}${elapsed !== null ? ` · ${runMinutes(elapsed)}` : ""}`;
  const steps = task.progress;
  return (
    <div data-part="run" className={inset ? "mx-4 row-group" : "row-group"}>
      <ListRow
        title={title}
        meta={meta(task.spentUsd !== null ? spendWords(task.spentUsd, task.spendCapUsd) : null, steps ? `step ${steps.step} of ${steps.of}` : null)}
        metaStyle="label"
        status={running ? "Live" : undefined}
        tone={running ? "live" : "neutral"}
        marks={task.gaming ? <GamingBadge task={task} /> : undefined}
        progress={steps ? { value: Math.max(0, steps.step - 1), min: 0, max: steps.of, tone: running ? "live" : "neutral" } : undefined}
      />
    </div>
  );
}

/** Spend against the cap, with the bar that warns past 70% and turns critical past 90%. */
function SpendPart({ task, inset }: { task: TaskView; inset: boolean }) {
  if (task.spentUsd === null) return null;
  return (
    <div data-part="spend" className="flex flex-col gap-2">
      <FieldRow label="Spend" inset={inset}>{spendWords(task.spentUsd, task.spendCapUsd)}</FieldRow>
      <div className={inset ? "px-4" : undefined}>
        <SpendBar spent={task.spentUsd} cap={task.spendCapUsd} />
      </div>
    </div>
  );
}

/** A field, an editable region or a text role: focus there is someone typing, which nothing takes away. */
const typing = (el: Element | null) => !!el && (el.matches("input, textarea, select, [contenteditable=''], [contenteditable='true']") || el.closest("[role=textbox], [role=combobox], [role=searchbox]") !== null);

/**
 * One task in full (Warpcore U-15's "Detail by state", for the live and waiting states; U-13, U-14).
 * As a `page` it is `/tasks/<id>`: the right column beside the list from 1024 px, a pushed screen
 * narrower, with the phone's own chrome (F6's `DetailChrome`) under 600. `beside` it stands in a
 * chat's panel or beside pane, and its way back is that chat's own things.
 *
 * Ended (A2): Done says what came of its changes and links to them; Stopped and Failed offer
 * "New task from this one". Planned (A4) is the plan to check and Start (U-12, `TaskPlan`).
 */
export function TaskDetail({ taskId, layout, auto = false }: { taskId: string; layout: "page" | "beside"; /** Shown beside the list because it's the list's first row (A3), not because the person opened it: it takes no focus, hears no answer keys, and has no way back. */ auto?: boolean }) {
  const [task, setTask] = useState<TaskView | null>(null);
  const [trace, setTrace] = useState<TaskTraceEntry[]>([]);
  const [receivedAt, setReceivedAt] = useState(0);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { refresh: refreshNeedsYou } = useNeedsYou();
  const { phone } = useAppFrame();
  const page = layout === "page";
  const root = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    api.task(taskId).then(
      (r) => {
        setTask(r.task);
        setTrace(r.trace);
        setReceivedAt(Date.now());
      },
      () => setMissing(true),
    );
  }, [taskId]);
  const live = task ? isTaskActive(task.state) || task.stopping : true;
  usePolling(load, live ? 2_500 : 15_000);

  // T1.4: opening it reads it. Only an unread one is marked, and a failure only leaves the dot until next time.
  const unread = task?.work?.unread === true;
  const openedId = task?.id;
  useEffect(() => {
    if (unread && openedId) api.taskSeen(openedId).catch(() => undefined);
  }, [unread, openedId]);

  // Whether this server can run tasks at all, which only the list of tasks says. A plan's Start waits on it.
  const planned = task?.state === "planned";
  const sessionId = task?.sessionId;
  const lookAtServer = useCallback(() => {
    if (!sessionId) return;
    api.tasks({ sessionId }).then(
      (r) => setBlocked(cantRun(r)),
      () => undefined,
    );
  }, [sessionId]);
  usePolling(lookAtServer, planned ? 15_000 : null);

  const changed = useCallback(
    (next: TaskView) => {
      setTask(next);
      refreshNeedsYou();
      load();
    },
    [load, refreshNeedsYou],
  );
  // Shown only as the list's first row, its question neither takes focus nor hears Y, N and 3: the person hasn't opened it.
  const host = useMemo(() => ({ onChange: changed, listen: !auto }), [changed, auto]);

  // Stop is one press (Warpcore 6.4), and keeps its word, working, until the server says the run has ended.
  const stop = () => {
    if (!task || stopping || task.stopping) return;
    setStopping(true);
    setProblem(null);
    api
      .taskAction(task.id, "stop")
      .then(changed, (err: unknown) => setProblem(wordsFor(err)))
      .finally(() => setStopping(false));
  };
  // A task outlives its chat (D17): once the chat is deleted there's nothing to open.
  const chatId = task?.sessionId ?? null;
  const openChat = () => chatId && navigate(sessionPath(chatId));
  // Stopped and Failed start again from a new task, filled from this one, its plan included (U-15, U-11).
  const [renewing, setRenewing] = useState(false);
  const [renewOpened, setRenewOpened] = useState(false);
  const renew = () => {
    setRenewOpened(true);
    setRenewing(true);
  };
  // An ended task can go for good (visual QA, 2026-11-29: a reminder made as a task had no way out).
  const [deleteAsk, setDeleteAsk] = useState(false);
  const deleted = (gone: TaskView) => {
    forgetTask(gone.id, gone.sessionId ?? null);
    if (page) goBack(TASKS_PATH);
    else navigate(TASKS_PATH);
  };
  const patch = () => task && api.taskDiff(task.id).then((diff) => savePatch(diff, task.title), (err: unknown) => setProblem(wordsFor(err)));

  // Opening the task's screen moves focus to a question's safe answer (Deny), unless someone is typing (U-13).
  const focusedFor = useRef<string | null>(null);
  const asking = task?.waiting?.kind === "question";
  useEffect(() => {
    if (!asking || auto || focusedFor.current === taskId) return;
    focusedFor.current = taskId;
    const frame = requestAnimationFrame(() => {
      if (typing(document.activeElement)) return;
      root.current?.querySelector<HTMLElement>("[data-prompt] [data-safe]")?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [asking, auto, taskId]);

  const run = useMemo(() => (task ? traceOf(trace, task.state) : { steps: [], marks: [] }), [task, trace]);
  const ticking = !!task && isTaskActive(task.state) && task.elapsedMs !== null;
  const now = useNow(ticking);
  const elapsed = task?.elapsedMs == null ? null : task.elapsedMs + (ticking ? Math.max(0, now - receivedAt) : 0);

  const ended = task ? isTaskEnded(task.state) : false;
  const waiting = task?.state === "needs_you" ? task.waiting : null;
  const runs = !!task && !planned && !ended && !waiting;
  const proposal = waiting?.kind === "proposal";
  // A proposal has a diff. So may a run stopped or failed after it changed files: the server keeps what it made.
  const hasDiff = proposal || trace.some((entry) => entry.event.type === "proposal" || (ended && entry.event.type === "file_changed"));
  const canStop = !!task && !planned && !ended;
  const stopBusy = stopping || !!task?.stopping;
  // Phone page: the frame's column scrolls, under the floating chrome. Elsewhere the detail scrolls by
  // itself and the needs-you block stands at its foot, always in view (U-13).
  const columnScrolls = page && phone;
  const blockInline = phone;
  const back = () => goBack(TASKS_PATH);
  // A phone's rows and headers reach the screen's edges with their own 16 inside; everything else keeps 16 in.
  const pad = (node: ReactNode) => (columnScrolls ? <div className="px-4">{node}</div> : node);

  // Beside a chat the pane draws the head (overline, title, Close): the detail brings only its body.
  const head = task && page ? <AppFramePageHead size="sm" gap="none" overline={headOverline(task)} title={task.title} /> : null;

  const buttons = (children: ReactNode) => (
    <div data-part="buttons" className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-3">{children}</div>
    </div>
  );
  const stopButton = (
    <Button variant="secondary" loading={stopBusy} focusableWhenDisabled onClick={stop}>
      <Icon name="stop--filled" data-icon="inline-start" />
      Stop
    </Button>
  );
  const openChatButton = (
    <Button variant="secondary" onClick={openChat}>
      <Icon name="chat" data-icon="inline-start" />
      Open chat
    </Button>
  );
  const renewable = task?.state === "stopped" || task?.state === "failed";
  // New task from this one is the screen's one solid action (its button here, or the phone's bottom row).
  useClaimPrimary(renewable && page);
  const renewButton = (
    <Button onClick={renew}>
      <Icon name="renew" data-icon="inline-start" />
      New task from this one
    </Button>
  );
  const deleteButton = (
    <Button variant="ghost" onClick={() => setDeleteAsk(true)}>
      <Icon name="trash-can" data-icon="inline-start" />
      Delete
    </Button>
  );
  const problemLine = problem && (
    <p role="alert" className="type-caption text-critical-text">
      {problem}
    </p>
  );
  // On a phone the task's own screen says a proposal waits with its bottom row's primary, Review changes, and its
  // Stop: no yellow block over the content as well (decisions §1.3, Mobile 07). Questions and holds keep theirs:
  // they are where the person answers.
  const block = task && waiting && !(phone && page && proposal) ? <TaskNeedsYouBlock task={task} /> : null;

  let body: ReactNode = null;
  if (task && planned) {
    // The plan to check before anything runs (U-12): what was asked, the steps to change, Runs with, Start.
    const asked = askedBeyond(task);
    body = (
      <>
        {asked && pad(<Asked text={asked} />)}
        <TaskPlan key={task.id} task={task} blocked={blocked} chrome={page && phone} inset={columnScrolls} onChange={changed} onBack={back} onOpenChat={openChat} />
      </>
    );
  } else if (task && ended) {
    // Done, Stopped and Failed (U-15): how it ended, where its changes went, the changes, and the steps.
    const failed = task.state === "failed";
    // "Stopped." under a head that already says Stopped says it twice (visual QA, 2026-11-29): only words that add something show.
    const outcome = task.outcome && task.outcome.replace(/[.\s]+$/, "").toLowerCase() !== stateWord(task).toLowerCase() ? task.outcome : null;
    body = (
      <>
        {failed ? (
          pad(<Banner tone="critical" title="Failed" body={outcome ?? undefined} data-part="failed" />)
        ) : outcome ? (
          pad(<p data-part="outcome" className="type-body whitespace-pre-wrap wrap-anywhere">{outcome}</p>)
        ) : null}
        {task.resultUrl &&
          pad(
            <a data-part="result" href={task.resultUrl} target="_blank" rel="noreferrer noopener" className={buttonVariants({ variant: "secondary", size: "sm", className: "self-start" })}>
              <Icon name="launch" data-icon="inline-start" />
              {task.resultUrl.includes("/pull/") ? "Pull request" : "Commit"}
            </a>,
          )}
        {hasDiff && <Changes key={`${task.id}:${task.state}`} task={task} inset={columnScrolls} />}
        {task.state === "done" && <RunsWith task={task} inset={columnScrolls} />}
        {task.plan.length > 0 ? (
          <StepsPart task={task} steps={run.steps} marks={run.marks} inset={columnScrolls} />
        ) : (
          pad(<p className="type-caption text-muted-foreground">No steps ran.</p>)
        )}
        <TerminalPart trace={trace} inset={columnScrolls} />
        {!phone && buttons([...(renewable ? [<span key="renew">{renewButton}</span>] : []), <span key="chat">{openChatButton}</span>, <span key="delete">{deleteButton}</span>])}
        {problemLine && pad(problemLine)}
      </>
    );
  } else if (task && runs) {
    body = (
      <>
        <RunRow task={task} elapsed={elapsed} inset={columnScrolls} />
        <RunsWith task={task} asked inset={columnScrolls} />
        <ActivityPart trace={trace} inset={columnScrolls} />
        <TerminalPart trace={trace} inset={columnScrolls} />
        {!phone && buttons([<span key="stop">{stopButton}</span>, <span key="chat">{openChatButton}</span>])}
        {problemLine && pad(problemLine)}
      </>
    );
  } else if (task && waiting) {
    const asked = askedBeyond(task);
    body = (
      <>
        {asked && pad(<Asked text={asked} />)}
        {blockInline && pad(block)}
        <RunsWith task={task} inset={columnScrolls} />
        {task.plan.length > 0 && <StepsPart task={task} steps={run.steps} marks={run.marks} inset={columnScrolls} />}
        <SpendPart task={task} inset={columnScrolls} />
        {!phone && buttons(proposal ? <span>{openChatButton}</span> : [<span key="stop">{stopButton}</span>, <span key="chat">{openChatButton}</span>])}
        {problemLine && pad(problemLine)}
      </>
    );
  }

  // A plan holds its own phone chrome: its Start and Cancel task live with its steps.
  const chrome =
    page && task && planned ? null : page && task ? (
      <DetailChrome
        back={{ onBack: back, label: "Back to Tasks" }}
        actions={
          ended ? (
            <AdaptiveMenu title="Task actions" trigger={<FloatButton size="l" icon="overflow-menu--horizontal" label="Task actions" />}>
              {hasDiff && (
                <AdaptiveMenuItem icon="download" onSelect={() => void patch()}>
                  Patch
                </AdaptiveMenuItem>
              )}
              <AdaptiveMenuItem icon="trash-can" variant="destructive" onSelect={() => setDeleteAsk(true)}>
                Delete
              </AdaptiveMenuItem>
            </AdaptiveMenu>
          ) : (
            <AdaptiveMenu title="Task actions" trigger={<FloatButton size="l" icon="overflow-menu--horizontal" label="Task actions" />}>
              <AdaptiveMenuItem icon="chat" onSelect={openChat}>
                Open chat
              </AdaptiveMenuItem>
              {hasDiff && (
                <AdaptiveMenuItem icon="download" onSelect={() => void patch()}>
                  Patch
                </AdaptiveMenuItem>
              )}
            </AdaptiveMenu>
          )
        }
        start={
          ended ? (
            <FloatButton size="l" icon="chat" label="Open chat" onClick={openChat} />
          ) : canStop ? (
            <FloatButton size="l" extended icon="stop--filled" label="Stop" aria-busy={stopBusy || undefined} aria-disabled={stopBusy || undefined} onClick={stop} />
          ) : undefined
        }
        end={
          proposal ? (
            <FloatButton size="l" kind="primary" icon="arrow--right" label="Review changes" onClick={() => openBeside("diff", task.id)} />
          ) : renewable ? (
            <FloatButton size="l" kind="primary" icon="renew" label="New task from this one" onClick={renew} />
          ) : undefined
        }
      />
    ) : page && missing ? (
      <DetailChrome back={{ onBack: back, label: "Back to Tasks" }} />
    ) : null;

  const content =
    missing && !task ? (
      <EmptyState data-part="gone" title="That task isn't here any more" />
    ) : task ? (
      <TaskBlockHostProvider value={host}>
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-6">
            {head}
            {body}
          </div>
        </div>
      </TaskBlockHostProvider>
    ) : null;

  return (
    <div ref={root} data-layout={layout} data-task-detail={taskId} className={columnScrolls ? "flex flex-col pb-6" : "flex min-h-0 flex-1 flex-col"}>
      {chrome}
      {task && ended && <DeleteTaskAsk task={deleteAsk ? task : null} onOpenChange={setDeleteAsk} onDeleted={deleted} />}
      {task && renewOpened && (
        <Suspense fallback={null}>
          <NewTaskLayer open={renewing} onOpenChange={setRenewing} from={task} />
        </Suspense>
      )}
      {/* A phone's way back is its top bar; at medium width it's the frame's (the status line's back). Beside the list
          (from 1024 px) choosing another row is the way: no control over the drawn head (Desktop 01, decisions §14).
          Beside a chat the pane's own Close is. */}
      {columnScrolls ? (
        content
      ) : (
        <>
          <div data-detail-scroller className={`min-h-0 flex-1 overflow-y-auto pointer-fine:fade-y ${page ? "pt-(--page-top) pe-4" : "px-3"} pb-6`}>
            {content}
          </div>
          {!blockInline && block && (
            <div data-detail-foot className={`shrink-0 pt-4 pb-6 ${page ? "pe-4" : "px-3"}`}>
              <TaskBlockHostProvider value={host}>{block}</TaskBlockHostProvider>
            </div>
          )}
        </>
      )}
    </div>
  );
}

