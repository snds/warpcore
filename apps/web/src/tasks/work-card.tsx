import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AdaptiveMenu, AdaptiveMenuItem, Button, buttonVariants, ConfirmDialog, Icon, IconButton, ListRow, StatusOrb, useAppFrame, type StatusOrbState } from "@unicron/ui";
import { isTaskActive, type TaskView } from "@warpcore/contracts";
import type { PullReview } from "@warpcore/contracts/pulls";
import { api } from "../chat/api";
import { taskReviewPath } from "../chat/route";
import { useConversation } from "../chat/conversation-state";
import { QuestionCard } from "../chat/question-card";
import { counted, meta, runMinutes } from "../shell/format";
import { navigate, openBeside } from "../shell/navigation";
import { onThisComputer } from "../shell/projects";
import { RowChevron } from "../shell/row-group";
import { useViewer } from "../shell/status";
import { TaskBlockHostProvider, TaskNeedsYouBlock, wordsFor } from "./task-block";
import { approveWord, changedFiles, lineCounts, mostFirst, shortName, type ChangedFile } from "./changed-files";
import { FileLine } from "../chat/context-panel/file-bits";
import { useContextControls, useConversationPanel } from "../chat/panel-state";
import { usePull } from "./pull-review";
import { ExpertReviews } from "./expert-reviews";
import { repoPath } from "./task-words";

/** How many files the card names before it says how many more. */
const FILES = 3;

/**
 * Work asked for in a chat, where it was asked (Sean, 2026-12-26): how far it is, what it asks, and its changes when
 * they're ready. The words around it are the chat's own messages, so the card repeats none of them.
 */
export function WorkCard({ task, onChange }: { task: TaskView; onChange: (task: TaskView) => void }) {
  const { answer, setAnswering } = useConversation();
  const here = onThisComputer(useViewer());
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const { phone } = useAppFrame();
  const running = isTaskActive(task.state);
  const waiting = task.waiting;
  const proposal = waiting?.kind === "proposal" ? waiting : null;
  const diff = useDiffNow(task, proposal !== null);
  const pull = usePull(task) ?? null;
  const files = useMemo(() => changedFiles(diff, proposal?.files ?? null).sort(mostFirst), [diff, proposal]);

  const act = (what: string, run: () => Promise<TaskView>) => {
    setBusy(what);
    setProblem(null);
    return run()
      .then(onChange, (err: unknown) => setProblem(wordsFor(err)))
      .finally(() => setBusy(null));
  };
  const { showChanges, tab, changes, full } = useContextControls();
  const panel = useConversationPanel();
  // Its changes stand beside it, with the same files and buttons: the card says only what it is and how far.
  const shownBeside = proposal !== null && panel.placement === "beside" && panel.open && !full && tab === "changes" && (changes.taskId === null || changes.taskId === task.id);
  const again = <Again task={task} />;

  // A permission or a hold is the needs-you block's: its keys, its clock and its words.
  if (waiting && !proposal && !(waiting.kind === "question" && !waiting.permission))
    return (
      <TaskBlockHostProvider value={{ onChange, listen: true }}>
        <TaskNeedsYouBlock task={task} />
      </TaskBlockHostProvider>
    );

  let body: ReactNode = null;
  let foot: ReactNode = null;
  if (running && !task.stopping) {
    if (task.plan.length > 1)
      body = (
        <ol aria-label="Steps" className="flex flex-col gap-2">
          {task.plan.map((step, at) => (
            <li key={at} className="flex items-start gap-3 type-ui" aria-current={at === task.stepsDone ? "step" : undefined}>
              <span className="flex h-5 items-center">
                <StatusOrb size="sm" tooltip={false} state={at < task.stepsDone ? "done" : at === task.stepsDone ? "working" : "idle"} label={at < task.stepsDone ? "Done" : at === task.stepsDone ? "Now" : "Later"} />
              </span>
              <span className="min-w-0 wrap-anywhere">{step}</span>
            </li>
          ))}
        </ol>
      );
    foot = (
      <>
        <Button variant="secondary" size="sm" loading={busy === "stop"} onClick={() => void act("stop", () => api.taskAction(task.id, "stop"))}>
          <Icon name="stop--filled" data-icon="inline-start" />
          Stop
        </Button>
        {here && <span className="ms-auto type-caption text-text-secondary">You can leave this chat. It keeps going while Warpcore is open.</span>}
      </>
    );
  } else if (waiting?.kind === "question") {
    const choices = waiting.choices ?? [];
    body =
      choices.length > 1 ? (
        // Lines up with the card's title, as the rest of its body does.
        <div className="-mx-3 -my-3">
          <QuestionCard
            question={{ question: waiting.question, choices, recommended: choices.find((it) => it.recommended)?.label }}
            onChoose={(label) => answer(label)}
            // What's typed is a message like any other here, and goes to the agent.
            onElse={() => setAnswering({ sessionId: null, callId: `${task.id}:${task.updatedAt}`, question: waiting.question })}
          />
        </div>
      ) : (
        <p className="type-ui-emphasis whitespace-pre-wrap wrap-anywhere">{waiting.question}</p>
      );
  } else if (proposal && !shownBeside) {
    const word = approveWord(proposal.applyAs, task.repo?.baseRef ?? "");
    body = files.length > 0 && (
      <div role="list" aria-label="Changed files" className="flex flex-col overflow-hidden rounded-md rule-box">
        {files.slice(0, FILES).map((file) => (
          <FileLine key={file.path} file={file} name={shortName(file.path, files)} onClick={() => showChanges(task.id, file.path)} after={<RowChevron />} />
        ))}
        {files.length > FILES && <ListRow role="listitem" size={phone ? "compact" : "default"} title={counted(files.length - FILES, "more file")} onClick={() => showChanges(task.id)} action={<RowChevron />} />}
      </div>
    );
    foot = (
      <>
        <Button size="sm" onClick={() => showChanges(task.id)}>
          See the changes
        </Button>
        <Button variant="secondary" size="sm" loading={busy === "send"} disabled={proposal.applyBlocked !== null} disabledReason={proposal.applyBlocked ?? undefined} onClick={() => void act("send", () => api.approveTask(task.id, []))}>
          {word}
        </Button>
        {!phone && (
          <span className="ms-auto">
            <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => setDiscarding(true)}>
              Discard
            </Button>
          </span>
        )}
      </>
    );
  } else if (task.resolution === "applied" && task.resultUrl) {
    foot = (
      <>
        {pull?.waits && (
          <Button size="sm" onClick={() => navigate(taskReviewPath(task.id))}>
            Review
          </Button>
        )}
        <a className={buttonVariants({ variant: "secondary", size: "sm" })} href={task.resultUrl} target="_blank" rel="noreferrer">
          Open on GitHub
          <Icon name="launch" data-icon="inline-end" />
        </a>
      </>
    );
  } else if (task.state === "failed") {
    body = task.outcome && <p className="type-ui wrap-anywhere">{task.outcome}</p>;
    foot = again;
  }

  return (
    <div className="flex flex-col gap-2">
      {running && task.repo && (
        <p className="type-body">
          {"On it. I'm working in a copy of "}
          <strong className="type-body-emphasis">{repoPath(task.repo.remote)}</strong>
          {here ? ", so your files stay as they are." : "."}
        </p>
      )}
      <section aria-label={task.title} data-work-card={task.id} data-state={task.state} className="flex min-w-0 flex-col rounded-lg bg-surface-raised rule-box">
        <div className="flex min-w-0 gap-3 px-4 pt-4">
          <span className="flex h-5 shrink-0 items-center">
            <StatusOrb state={pull?.waits ? "needs-you" : orbOf(task)} tooltip={false} aria-hidden />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
              <h3 className="type-ui-emphasis wrap-anywhere">{task.title}</h3>
              <p className="type-caption text-text-secondary" role="status">
                {pull ? pullStands(pull) : standsAt(task, files)}
              </p>
          </div>
          <AdaptiveMenu title={task.title} trigger={<IconButton icon="overflow-menu--horizontal" size="icon-sm" label="More" />}>
            <AdaptiveMenuItem icon="list" onSelect={() => openBeside("task", task.id)}>
              See what it did
            </AdaptiveMenuItem>
            {/* A phone's row has no room for a third button. */}
            {phone && proposal && (
              <AdaptiveMenuItem icon="trash-can" disabled={busy !== null} onSelect={() => setDiscarding(true)}>
                Discard
              </AdaptiveMenuItem>
            )}
          </AdaptiveMenu>
        </div>
        {/* Under the title, and as wide as the card: the menu takes no room from it. */}
        <div className="flex min-w-0 flex-col gap-4 ps-11 pe-4 pt-4 pb-4 empty:pt-0">
            {proposal?.reviews && proposal.reviews.length > 0 && <ExpertReviews reviews={proposal.reviews} />}
            {body}
            {problem && (
              <p role="alert" className="type-caption text-critical-text">
                {problem}
              </p>
            )}
        </div>
        {foot && <div className="flex flex-wrap items-center gap-2 px-4 py-3 rule-t">{foot}</div>}
      </section>
      {proposal && <p className="type-caption text-text-secondary">Want something different? Just say so here.</p>}
      <ConfirmDialog
        open={discarding}
        onOpenChange={setDiscarding}
        title="Discard these changes?"
        confirmLabel="Discard"
        tone="destructive"
        onConfirm={() => api.taskAction(task.id, "reject").then(onChange)}
      />
    </div>
  );
}

/** Says the newest words to an agent once more. */
function Again({ task }: { task: TaskView }) {
  const { retry } = useConversation();
  return (
    <Button variant="secondary" size="sm" onClick={() => void retry({ alias: task.alias })}>
      Try again
    </Button>
  );
}

export function orbOf(task: TaskView): StatusOrbState {
  if (task.state === "needs_you") return "needs-you";
  if (task.state === "queued" || task.state === "planned") return "queued";
  if (isTaskActive(task.state)) return "working";
  return task.state === "failed" || task.state === "stopped" ? task.state : task.resolution === "rejected" ? "stopped" : "done";
}

/** `Needs your approval · Server setup and updates`. */
export function pullStands(pull: PullReview): string {
  if (pull.state !== "open") return pull.state === "merged" ? "The changes are in" : "Closed without the changes";
  if (!pull.waits) return "Pull request open";
  return meta("Needs your approval", ...pull.protected.map((it) => it.group));
}

/** `Step 2 of 3`, `Working · 4 min`, `Waiting for your answer`, `Ready for you · 14 files`. */
export function standsAt(task: TaskView, files: readonly ChangedFile[] = []): string {
  if (task.stopping) return "Stopping";
  if (task.waiting?.kind === "question") return "Waiting for your answer";
  if (task.waiting?.kind === "proposal") {
    const add = files.reduce((sum, it) => sum + (it.additions ?? 0), 0);
    const del = files.reduce((sum, it) => sum + (it.deletions ?? 0), 0);
    return meta("Ready for you", counted(task.waiting.files.length, "file"), add + del > 0 && lineCounts(add, del));
  }
  if (task.state === "queued" || task.state === "planned") return "Starting";
  if (isTaskActive(task.state)) return task.plan.length > 1 && task.progress ? `Step ${Math.min(task.progress.step, task.progress.of)} of ${task.progress.of}` : meta("Working", task.elapsedMs !== null && runMinutes(task.elapsedMs));
  if (task.resolution === "applied") return task.resultUrl && /\/pull\/\d+/.test(task.resultUrl) ? "Pull request open" : "Changes sent";
  if (task.resolution === "rejected") return "Discarded";
  return task.state === "failed" ? "Didn't finish" : task.state === "stopped" ? "Stopped" : "Done";
}

/** Its changes as they are now: read again each time it stops with new ones. */
function useDiffNow(task: TaskView, wanted: boolean): string | null {
  const [read, setRead] = useState<{ for: string; diff: string } | null>(null);
  const key = `${task.id}:${task.updatedAt}`;
  const current = useRef(key);
  current.current = key;
  useEffect(() => {
    if (!wanted) return;
    api.taskDiff(task.id).then(
      (diff) => current.current === key && setRead({ for: key, diff }),
      // The files are named without their counts.
      () => {},
    );
  }, [key, task.id, wanted]);
  return wanted && read?.for === key ? read.diff : null;
}
