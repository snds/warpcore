import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AdaptiveMenu, AdaptiveMenuItem, Badge, Button, buttonVariants, ConfirmDialog, Icon, IconButton, ListRow, StatusOrb, TruncatedText, useAppFrame, type StatusOrbState } from "@unicron/ui";
import { isTaskActive, type TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { counted, meta, runMinutes } from "../shell/format";
import { openBeside } from "../shell/navigation";
import { onThisComputer } from "../shell/projects";
import { RowChevron } from "../shell/row-group";
import { useViewer } from "../shell/status";
import { TaskBlockHostProvider, TaskNeedsYouBlock, wordsFor } from "./task-block";
import { approveWord, changedFiles, lineCounts, type ChangedFile } from "./task-review";
import { repoPath } from "./task-words";

/** How many files the card names before it says how many more. */
const FILES = 3;

/**
 * Work asked for in a chat, where it was asked (Sean, 2026-12-26): how far it is, what it asks, and its changes when
 * they're ready. The words around it are the chat's own messages, so the card repeats none of them.
 */
export function WorkCard({ task, onChange }: { task: TaskView; onChange: (task: TaskView) => void }) {
  const { answer } = useConversation();
  const here = onThisComputer(useViewer());
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const { phone } = useAppFrame();
  const running = isTaskActive(task.state);
  const waiting = task.waiting;
  const proposal = waiting?.kind === "proposal" ? waiting : null;
  const diff = useDiffNow(task, proposal !== null);
  const files = useMemo(() => changedFiles(diff, proposal?.files ?? null).sort(mostFirst), [diff, proposal]);

  const act = (what: string, run: () => Promise<TaskView>) => {
    setBusy(what);
    setProblem(null);
    return run()
      .then(onChange, (err: unknown) => setProblem(wordsFor(err)))
      .finally(() => setBusy(null));
  };
  const seeChanges = () => openBeside("diff", task.id);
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
    const first = Math.max(0, choices.findIndex((it) => it.recommended));
    body = (
      <div className="flex flex-col gap-3">
        <p className="type-ui-emphasis whitespace-pre-wrap wrap-anywhere">{waiting.question}</p>
        {choices.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {choices.map((it, at) => (
              <Button key={it.label} size="sm" variant={at === first ? "default" : "secondary"} disabled={busy !== null} onClick={() => (setBusy("answer"), void Promise.resolve(answer(it.label)).finally(() => setBusy(null)))}>
                {it.label}
              </Button>
            ))}
            <span className="type-caption text-text-secondary">Or reply below</span>
          </div>
        )}
      </div>
    );
  } else if (proposal) {
    const word = approveWord(proposal.applyAs, task.repo?.baseRef ?? "");
    body = files.length > 0 && (
      <div role="list" aria-label="Changed files" className="flex flex-col overflow-hidden rounded-md rule-box">
        {files.slice(0, FILES).map((file) => (
          <FileLine key={file.path} file={file} name={shortName(file.path, files)} onClick={seeChanges} />
        ))}
        {files.length > FILES && <ListRow role="listitem" title={counted(files.length - FILES, "more file")} onClick={seeChanges} action={<RowChevron />} />}
      </div>
    );
    foot = (
      <>
        <Button size="sm" onClick={seeChanges}>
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
      <a className={buttonVariants({ variant: "secondary", size: "sm" })} href={task.resultUrl} target="_blank" rel="noreferrer">
        Open on GitHub
        <Icon name="launch" data-icon="inline-end" />
      </a>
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
            <StatusOrb state={orbOf(task)} tooltip={false} aria-hidden />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
              <h3 className="type-ui-emphasis wrap-anywhere">{task.title}</h3>
              <p className="type-caption text-text-secondary" role="status">
                {standsAt(task, files)}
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

const STATE_LETTER = { added: ["N", "New"], modified: ["E", "Edited"], deleted: ["D", "Deleted"], renamed: ["R", "Renamed"] } as const;

function FileLine({ file, name, onClick }: { file: ChangedFile; name: string; onClick: () => void }) {
  const [letter, word] = STATE_LETTER[file.state];
  return (
    <ListRow
      role="listitem"
      leading={<Badge title={word}>{letter}</Badge>}
      title={
        <TruncatedText cut="middle" tabIndex={-1}>
          {name}
        </TruncatedText>
      }
      onClick={onClick}
      action={
        <span className="pointer-events-none flex items-center gap-2 type-meta tabular-nums">
          {!!file.additions && <span>{`+${file.additions}`}</span>}
          {!!file.deletions && <span className="text-critical-text">{`−${file.deletions}`}</span>}
          <RowChevron />
        </span>
      }
    />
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

/** A file by its own name, with its folder when another one here has the same name. */
const shortName = (path: string, files: readonly ChangedFile[]) => {
  const own = path.split("/").at(-1)!;
  return files.some((it) => it.path !== path && it.path.split("/").at(-1) === own) ? path.split("/").slice(-2).join("/") : own;
};
const size = (it: ChangedFile) => (it.additions ?? 0) + (it.deletions ?? 0);
/** Most changed first; what a tool wrote, such as a lockfile, last. */
export const mostFirst = (a: ChangedFile, b: ChangedFile) => Number(isGenerated(a.path)) - Number(isGenerated(b.path)) || size(b) - size(a) || a.path.localeCompare(b.path);
export const isGenerated = (path: string) => /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|composer\.lock|Gemfile\.lock|go\.sum)$|(^|\/)(dist|build|generated|__generated__|__snapshots__)\/|\.(min\.(js|css)|snap|map|tsbuildinfo)$/.test(path);

function orbOf(task: TaskView): StatusOrbState {
  if (task.state === "needs_you") return "needs-you";
  if (task.state === "queued" || task.state === "planned") return "queued";
  if (isTaskActive(task.state)) return "working";
  return task.state === "failed" || task.state === "stopped" ? task.state : task.resolution === "rejected" ? "stopped" : "done";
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
