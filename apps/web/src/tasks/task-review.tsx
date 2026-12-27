import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { AppFramePageHead, Button, ConfirmDialog, DiffBlock, EmptyState, FloatButton, formatListCount, Icon, ListRow, parseUnifiedDiff, SectionHeader, TruncatedText, useAppFrame, useViewport, type DiffFile, type DiffFileState } from "@unicron/ui";
import { isTaskActive, isTaskEnded, type FileChange, type TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { taskPath } from "../chat/route";
import { DetailChrome } from "../shell/detail-chrome";
import { useClaimPrimary } from "../shell/primary";
import { meta } from "../shell/format";
import { goBack, navigate, openBeside } from "../shell/navigation";
import { wordsFor } from "./task-block";
import { useNeedsYou, usePolling } from "./tasks-state";

/** A file's state, in the words of decisions §11. */
export const CHANGE_WORD: Record<DiffFileState, string> = { added: "Added", modified: "Modified", deleted: "Deleted", renamed: "Renamed" };

/** One changed file, with its lines when the diff has come, and how many it adds and removes. */
export type ChangedFile = { path: string; previousPath?: string; state: DiffFileState; lines: DiffFile["lines"] | null; additions: number | null; deletions: number | null };

/** The files a diff changes, counted from its own lines. Before the diff comes, the proposal's own list, uncounted. */
export function changedFiles(diff: string | null, listed: FileChange[] | null): ChangedFile[] {
  if (diff) {
    return parseUnifiedDiff(diff).map((file) => ({
      path: file.path,
      previousPath: file.previousPath,
      state: file.state,
      lines: file.lines,
      additions: file.lines.filter((line) => line.kind === "added").length,
      deletions: file.lines.filter((line) => line.kind === "removed").length,
    }));
  }
  return (listed ?? []).map((file) => ({ path: file.path, state: file.change, lines: null, additions: null, deletions: null }));
}

/** `+212 −48`, with a true minus sign. */
export const lineCounts = (additions: number, deletions: number) => `+${additions} −${deletions}`;

/** `main moved 3 commits since Start.`, or null when it hasn't, or nobody knows. */
export function behindLine(behind: number | null, baseRef: string): string | null {
  if (!behind || !baseRef) return null;
  return `${baseRef} moved ${behind === 1 ? "1 commit" : `${formatListCount(behind)} commits`} since Start. Accept lands on the newest, and stops if a file here changed there.`;
}

/** How far the base branch has moved since the task started, asked once the review is open. */
function useBehind(taskId: string, asking: boolean): number | null {
  const [behind, setBehind] = useState<number | null>(null);
  useEffect(() => {
    if (!asking) return;
    let live = true;
    // Quiet when it fails: the line just doesn't show.
    api.taskBehind(taskId).then((n) => live && setBehind(n), () => undefined);
    return () => {
      live = false;
    };
  }, [taskId, asking]);
  return behind;
}

/** The review's summary: `06 files · +212 −48`, the counts only once the diff has come. */
export function changeSummary(files: ChangedFile[]): string {
  const counted = files.every((file) => file.additions !== null);
  const add = files.reduce((sum, file) => sum + (file.additions ?? 0), 0);
  const del = files.reduce((sum, file) => sum + (file.deletions ?? 0), 0);
  return meta(`${formatListCount(files.length)} ${files.length === 1 ? "file" : "files"}`, counted && files.length ? lineCounts(add, del) : null);
}

/** What approving does, as the server says (decisions §12): push to the task's base branch, open a pull request, or just Approve. */
/**
 * The line under the decision (Desktop 02): what approving does, and that nothing lands any other way.
 * Approving happens only here, by a press: never from a swipe or a notification (apps-contract §4).
 */
export function approveConsequence(applyAs: "push" | "pull_request" | null, baseRef: string): string {
  const what = applyAs === "push" ? `Approving pushes to ${baseRef}.` : applyAs === "pull_request" ? `Approving opens a pull request into ${baseRef}.` : "Approving applies the changes.";
  return `${what} Nothing lands from a swipe or a notification.`;
}

export function approveWord(applyAs: "push" | "pull_request" | null, baseRef: string): string {
  if (applyAs === "push") return `Push to ${baseRef}`;
  if (applyAs === "pull_request") return "Open pull request";
  return "Approve";
}

export function savePatch(diff: string, name: string) {
  const url = URL.createObjectURL(new Blob([diff], { type: "text/x-diff" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name.replace(/[^\w.-]+/g, "-").slice(0, 60) || "task"}.patch`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The diff, fetched once a task has one. `""` when the server has none to give. */
export function useTaskDiff(taskId: string, wanted: boolean): string | null {
  const [diff, setDiff] = useState<string | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    api.taskDiff(taskId).then(
      (text) => current && setDiff(text),
      () => current && setDiff(""),
    );
    return () => {
      current = false;
    };
  }, [taskId, wanted]);
  return diff;
}

/** One file's row: the path cut in the middle, its counts, its state word. */
function FileRow({ file, selected, onClick, expanded, controls, leftOut, action }: { file: ChangedFile; selected?: boolean; onClick: () => void; expanded?: boolean; controls?: string; leftOut?: boolean; action?: ReactNode }) {
  return (
    <ListRow
      title={
        // The row's own button says the whole path; the cut text is a picture of it, so it takes no focus of its own.
        <TruncatedText cut="middle" tabIndex={-1}>
          {file.path}
        </TruncatedText>
      }
      meta={file.additions !== null ? lineCounts(file.additions, file.deletions ?? 0) : undefined}
      status={leftOut ? "Left out" : CHANGE_WORD[file.state]}
      selected={selected}
      onClick={onClick}
      action={action}
      mainRender={expanded === undefined ? undefined : <span aria-expanded={expanded} aria-controls={expanded ? controls : undefined} />}
    />
  );
}

/** One file's lines, read only. */
function FileDiff({ file, header }: { file: ChangedFile; header: boolean }) {
  if (!file.lines) return null;
  return header ? (
    // Named "Diff of …", not DiffBlock's own "Changes to …", so the file list stays the one region named Changes.
    <DiffBlock path={file.path} previousPath={file.previousPath} state={file.state} lines={file.lines} aria-label={`Diff of ${file.path}`} />
  ) : (
    <DiffBlock lines={file.lines} aria-label={`Diff of ${file.path}`} />
  );
}

/**
 * Changes, in an ended task's detail (Warpcore U-15): a row per file, with Patch in the head. A row
 * opens its diff under it, read only. Nothing is decided here: that is the review's.
 */
export function Changes({ task, inset }: { task: TaskView; inset: boolean }) {
  const diff = useTaskDiff(task.id, true);
  const files = useMemo(() => changedFiles(diff, null), [diff]);
  const [open, setOpen] = useState<string | null>(null);
  const base = useId();
  if (!diff || files.length === 0) return null;
  return (
    <section aria-label="Changes" data-part="changes" className="flex flex-col">
      <SectionHeader
        title="Changes"
        level={3}
        inset={inset}
        action={
          <Button variant="ghost" size="sm" onClick={() => savePatch(diff, task.title)}>
            <Icon name="download" data-icon="inline-start" />
            Patch
          </Button>
        }
      />
      <ol className={inset ? "mx-4 row-group" : "row-group"}>
        {files.map((file, at) => {
          const shown = open === file.path;
          const id = `${base}-${at}`;
          return (
            <li key={file.path} data-file={file.path}>
              <FileRow file={file} expanded={shown} controls={id} onClick={() => setOpen(shown ? null : file.path)} />
              {shown && (
                <div id={id} className="px-4 pb-4">
                  <FileDiff file={file} header={false} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * A task's changes to review, `/tasks/<id>/review` (Mobile 08, Desktop 02; Warpcore U-15's Review),
 * and `TaskReview` beside a chat. The summary, the files, the chosen file's diff, and the decision:
 * Reject, which asks first, and one primary named by what approving does. Approving is one press
 * here, because this screen is the review. After either, the task takes the screen's place, ended.
 *
 * From 840 px of window the files and the diff stand in two columns; narrower, one. On a phone the
 * decision is the bottom row's, with words, and Patch is the top bar's.
 */
export function TaskReview({ taskId, layout, file }: { taskId: string; layout: "page" | "beside"; file?: string }) {
  const [task, setTask] = useState<TaskView | null>(null);
  const [missing, setMissing] = useState(false);
  const [approving, setApproving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(file ?? null);
  // Files the person took out of this change before accepting it (pi-desktop's per-file undo, at review).
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(() => new Set());
  const { refresh: refreshNeedsYou } = useNeedsYou();
  const { phone } = useAppFrame();
  const { width } = useViewport();
  const reasonId = useId();
  const diffRef = useRef<HTMLDivElement>(null);
  const page = layout === "page";
  const phonePage = page && phone;

  const load = useCallback(() => {
    api.task(taskId).then(
      (r) => setTask(r.task),
      () => setMissing(true),
    );
  }, [taskId]);
  const live = task ? isTaskActive(task.state) || task.stopping : true;
  usePolling(load, live ? 2_500 : 15_000);

  const proposal = task?.waiting?.kind === "proposal" ? task.waiting : null;
  const diff = useTaskDiff(taskId, !!task);
  const files = useMemo(() => changedFiles(diff, proposal?.files ?? null), [diff, proposal?.files]);
  const shown = files.find((f) => f.path === chosen) ?? files[0] ?? null;

  const toTask = () => (page ? goBack(taskPath(taskId)) : openBeside("task", taskId));
  const decided = (next: TaskView) => {
    setTask(next);
    refreshNeedsYou();
    // Decided: there's nothing left to review, so the task itself takes the screen's place.
    if (!isTaskEnded(next.state)) return;
    if (page) navigate(taskPath(taskId), { replace: true });
    else openBeside("task", taskId);
  };

  const blocked = proposal?.applyBlocked ?? null;
  const moved = behindLine(useBehind(taskId, proposal !== null && !blocked), task?.repo?.baseRef ?? "");
  // Approve (or Open pull request) is the screen's one solid action.
  useClaimPrimary(proposal !== null);
  const approve = () => {
    if (!task || !proposal || blocked || approving) return;
    setApproving(true);
    setProblem(null);
    api
      .approveTask(task.id, [...leftOut].filter((path) => files.some((f) => f.path === path)))
      .then(decided, (err: unknown) => setProblem(wordsFor(err)))
      .finally(() => setApproving(false));
  };
  const reject = () => {
    if (!task) return;
    return api.taskAction(task.id, "reject").then(decided);
  };
  const [rejectProblem, setRejectProblem] = useState<string | null>(null);
  const word = task ? approveWord(proposal?.applyAs ?? null, task.repo?.baseRef ?? "") : "Approve";
  const patch = () => diff && task && savePatch(diff, task.title);

  const confirm = (
    <ConfirmDialog
      open={asking}
      onOpenChange={(next) => {
        setAsking(next);
        if (!next) setRejectProblem(null);
      }}
      title="Reject these changes?"
      description="The task ends and nothing lands. The patch can still be downloaded."
      confirmLabel="Reject"
      tone="destructive"
      error={rejectProblem}
      onConfirm={() =>
        reject()?.catch((err: unknown) => {
          setRejectProblem(wordsFor(err));
          throw err;
        })
      }
    />
  );

  // On a phone the reason sits under the summary, where it is seen on arrival, tied to the bottom row's primary.
  // (The detail bottom row has no slot for a line above it, and the status strip already stands there.)
  const phoneReason = phonePage && proposal && blocked && (
    <p id={reasonId} data-part="blocked" className="type-caption text-support-foreground">
      {blocked}
    </p>
  );

  const kept = files.filter((f) => !leftOut.has(f.path));
  const summary = task && files.length > 0 ? meta(changeSummary(kept), kept.length < files.length && `${formatListCount(files.length - kept.length)} left out`) : null;
  // A file can be left out while Accept can land the rest; one always stays in (Reject is for none).
  const canLeaveOut = proposal !== null && !blocked && files.length > 1;
  const toggle = (path: string) =>
    setLeftOut((was) => {
      const next = new Set(was);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  const leaveOutButton = (f: ChangedFile) => {
    if (!canLeaveOut) return undefined;
    const out = leftOut.has(f.path);
    const last = !out && kept.length === 1;
    return (
      <Button variant="ghost" size="sm" aria-label={`${out ? "Put back" : "Leave out"} ${f.path}`} disabled={last} disabledReason={last ? "One file has to stay in. Reject to land none." : undefined} onClick={() => toggle(f.path)}>
        {out ? "Put back" : "Leave out"}
      </Button>
    );
  };
  const head = task ? (
    phonePage ? (
      <div data-part="summary" className="flex flex-col gap-1 px-4">
        {summary && <p className="type-overline text-muted-foreground">{summary}</p>}
        {proposal?.summary && <p className="type-body wrap-anywhere">{proposal.summary}</p>}
        {proposal && <p className="type-caption text-text-secondary">{approveConsequence(proposal.applyAs, task.repo?.baseRef ?? "")}</p>}
        {moved && <p data-part="behind" className="type-caption text-text-secondary">{moved}</p>}
        {phoneReason}
      </div>
    ) : (
      <div data-part="summary" className="flex flex-col gap-2">
        {/* Beside a chat the pane draws the head. */}
        {/* Beside the list the way back to the task sits in the head's trailing slot, not over the drawn head (Desktop 02). */}
        {page && (
          <AppFramePageHead
            size="sm"
            gap="none"
            overline={meta("Review", summary)}
            title={task.title}
            actions={<FloatButton size="m" icon="close" label="Back to the task" onClick={toTask} />}
          />
        )}
        {proposal?.summary && <p className="type-body wrap-anywhere text-support-foreground">{proposal.summary}</p>}
      </div>
    )
  ) : null;

  const list = files.length > 0 && (
    <section aria-label="Changes" data-part="files" className="flex flex-col">
      <SectionHeader
        title="Files"
        count={files.length}
        level={3}
        inset={phonePage}
        action={
          phonePage ? undefined : (
            <Button variant="ghost" size="sm" disabled={!diff} onClick={patch}>
              <Icon name="download" data-icon="inline-start" />
              Patch
            </Button>
          )
        }
      />
      <ol className="flex flex-col">
        {files.map((f) => (
          <li key={f.path} data-file={f.path}>
            <FileRow file={f} selected={shown?.path === f.path} onClick={() => choose(f.path)} leftOut={leftOut.has(f.path)} action={leaveOutButton(f)} />
          </li>
        ))}
      </ol>
    </section>
  );

  const decision =
    proposal && !phonePage ? (
      <div data-part="decision" className="flex flex-col gap-3">
        {/* What Accept does, or why it's off, is read before the buttons, never under them. */}
        <div className="flex flex-col gap-1">
          {blocked && (
            <p id={reasonId} data-part="blocked" className="type-caption text-support-foreground">
              {blocked}
            </p>
          )}
          {task && <p className="type-caption text-text-secondary">{approveConsequence(proposal.applyAs, task.repo?.baseRef ?? "")}</p>}
          {moved && <p data-part="behind" className="type-caption text-text-secondary">{moved}</p>}
        </div>
        <div className="flex flex-wrap items-start gap-3">
          <Button variant="secondary" onClick={() => setAsking(true)}>
            <Icon name="close" data-icon="inline-start" />
            Reject
          </Button>
          <Button loading={approving} disabled={!!blocked} focusableWhenDisabled aria-describedby={blocked ? reasonId : undefined} onClick={approve}>
            <Icon name="checkmark" data-icon="inline-start" />
            {word}
          </Button>
        </div>
      </div>
    ) : null;

  const problemLine = problem && (
    <p role="alert" className={`type-caption text-critical-text ${phonePage ? "px-4" : ""}`}>
      {problem}
    </p>
  );
  const diffPart = shown ? (
    <div ref={diffRef} data-part="diff" className={`flex min-w-0 flex-col gap-4 ${phonePage ? "px-4" : ""}`}>
      {shown.lines ? <FileDiff file={shown} header /> : null}
    </div>
  ) : null;

  const twoColumns = !phonePage && page && width >= 840;
  // In one column the diff is under the list: a chosen file brings it into view.
  const choose = (path: string) => {
    setChosen(path);
    if (!twoColumns) requestAnimationFrame(() => diffRef.current?.scrollIntoView?.({ block: "nearest" }));
  };
  const nothing = task && diff === "" && files.length === 0;
  const body = !task ? null : nothing ? (
    <EmptyState title="Nothing to review" body="This task has no changes to review." />
  ) : twoColumns ? (
    <div className="flex min-h-0 flex-1">
      <div data-part="review-list" className="flex min-h-0 w-(--c-app-frame-list) box-content shrink-0 flex-col gap-6 overflow-y-auto ps-4 pe-(--c-app-frame-split-gap) pt-(--page-top) pb-6 pointer-fine:fade-y">
        {head}
        {list}
      </div>
      {/* Columns split by a 1 px rule (Desktop 02: x 474), as the Tasks split is. */}
      <div data-part="review-diff" className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto ps-(--c-app-frame-split-gap) pe-6 pt-(--page-top) pb-6 rule-l pointer-fine:fade-y [--fade-y-keep:var(--stroke-rule)]">
        {diffPart}
        {decision}
        {problemLine}
      </div>
    </div>
  ) : (
    <div data-detail-scroller className={phonePage ? "flex flex-col gap-6 pb-6" : `flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto pb-6 pointer-fine:fade-y ${page ? "pt-(--page-top) pe-4" : "px-3"}`}>
      {head}
      {list}
      {diffPart}
      {decision}
      {problemLine}
    </div>
  );

  const chrome = phonePage ? (
    <DetailChrome
      title="Review"
      back={{ onBack: toTask, label: "Back to the task" }}
      actions={diff ? <FloatButton size="l" icon="download" label="Patch" onClick={patch} /> : undefined}
      start={proposal ? <FloatButton size="l" extended icon="close" label="Reject" onClick={() => setAsking(true)} /> : undefined}
      end={
        proposal ? (
          <FloatButton
            size="l"
            kind="primary"
            extended
            icon="checkmark"
            label={word}
            aria-disabled={blocked || approving ? true : undefined}
            aria-busy={approving || undefined}
            aria-describedby={blocked ? reasonId : undefined}
            onClick={approve}
          />
        ) : undefined
      }
    />
  ) : null;

  let content: ReactNode = body;
  if (missing && !task) content = <EmptyState data-part="gone" title="That task isn't here any more" />;

  return (
    <div data-review={taskId} data-layout={layout} className={phonePage ? "flex flex-col" : "flex min-h-0 flex-1 flex-col"}>
      {chrome}
      {/* Beside a chat the pane's head names the task, so the way to it says its word. (Beside the list it is in the head.) */}
      {!page && (
        <div className="flex items-center gap-2 px-3 pb-2">
          <Button variant="ghost" size="sm" aria-label="Back to the task" onClick={toTask}>
            <Icon name="arrow--left" data-icon="inline-start" />
            Task
          </Button>
        </div>
      )}
      {content}
      {confirm}
    </div>
  );
}
