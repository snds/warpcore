import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Button, Collapsible, CollapsibleContent, CollapsibleTrigger, formatRunDuration, Icon, Item, ItemContent, ItemGroup, ItemMain, ItemMedia, ItemTitle, RunTrace, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@unicron/ui";
import { type FileChange, isTaskActive, isTaskEnded, splitDiff, type TaskTraceEntry, type TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { ContextChip } from "./context-chip";
import { GamingMark } from "./gaming-mark";
import { MonitorHold, releaseHold } from "./monitor-hold";
import { repoName, Steps, wordsFor } from "./task-pane";
import { TaskQuestion } from "./task-question";
import { SpendBar, TaskOrb } from "./task-status";
import { usePolling, useNeedsYou } from "./tasks-state";
import { runOf, traceOf } from "./trace";

const CHANGE_ICON = { added: "add", modified: "edit", deleted: "remove", renamed: "drive_file_move" } as const;
const CHANGE_WORD = { added: "Added", modified: "Changed", deleted: "Deleted", renamed: "Renamed" } as const;

/** One file's part of the diff, with added and removed lines marked by more than colour. */
function DiffText({ text }: { text: string }) {
  const lines = text.split("\n").filter((line, at, all) => !(at === all.length - 1 && line === ""));
  return (
    <pre aria-label="Diff" className="mt-1 overflow-x-auto rounded-md border bg-muted/40 py-1 font-mono text-xs leading-relaxed">
      {lines.map((line, at) => {
        const meta = /^(diff --git|index |--- |\+\+\+ |new file mode|deleted file mode|similarity|rename (from|to))/.test(line);
        const tone = meta ? "text-muted-foreground" : line.startsWith("@@") ? "text-primary" : line.startsWith("+") ? "bg-success-surface" : line.startsWith("-") ? "bg-destructive/10" : "";
        return (
          <div key={at} className={`px-2 whitespace-pre ${tone}`}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
}

function saveDiff(diff: string, name: string) {
  const url = URL.createObjectURL(new Blob([diff], { type: "text/x-diff" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name.replace(/[^\w.-]+/g, "-").slice(0, 60) || "task"}.patch`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The changes a task proposes, beside it: the files, then a file's diff, then Accept or Reject. */
function Changes({ task, waitingFiles, onChange }: { task: TaskView; waitingFiles: FileChange[] | null; onChange: (task: TaskView) => void }) {
  const [diff, setDiff] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const reasonId = useId();
  const proposal = task.waiting?.kind === "proposal" ? task.waiting : null;

  useEffect(() => {
    api.taskDiff(task.id).then(setDiff, () => setDiff(""));
  }, [task.id]);

  const files = useMemo(() => (diff ? splitDiff(diff) : []), [diff]);
  const listed = files.length ? files.map((f) => f.file) : (waitingFiles ?? []);
  const open = files.find((f) => f.file.path === shown) ?? null;

  const act = (action: "approve" | "reject") => {
    setBusy(true);
    setProblem(null);
    api
      .taskAction(task.id, action)
      .then(onChange, (err: unknown) => setProblem(wordsFor(err)))
      .finally(() => setBusy(false));
  };

  if (diff === "" && !waitingFiles?.length) return null;
  const blocked = proposal?.applyBlocked ?? null;

  return (
    <section aria-label="Changes" className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h4 className="min-w-0 flex-1 text-sm font-medium">Changes</h4>
        <Button variant="ghost" size="sm" disabled={!diff} onClick={() => diff && saveDiff(diff, task.title)}>
          <Icon name="download" data-icon="inline-start" />
          Patch
        </Button>
      </div>
      <ItemGroup aria-label="Changed files">
        {listed.map((file) => (
          <div role="listitem" key={file.path}>
          <Collapsible open={shown === file.path} onOpenChange={(open) => setShown(open ? file.path : null)}>
            <Item size="xs">
              <CollapsibleTrigger render={<ItemMain />}>
                <ItemMedia>
                  <span className={`inline-flex ${file.change === "deleted" ? "text-destructive" : "text-muted-foreground"}`}>
                    <Icon name={CHANGE_ICON[file.change]} label={CHANGE_WORD[file.change]} />
                  </span>
                </ItemMedia>
                <div className="min-w-0 flex-1">
                  <ItemContent>
                    <ItemTitle>
                      <span className="line-clamp-1 font-mono text-xs wrap-anywhere">{file.path}</span>
                    </ItemTitle>
                  </ItemContent>
                </div>
                <span className="inline-flex shrink-0 text-muted-foreground">
                  <Icon name={shown === file.path ? "keyboard_arrow_up" : "keyboard_arrow_down"} />
                </span>
              </CollapsibleTrigger>
            </Item>
            <CollapsibleContent>{open && shown === file.path && <DiffText text={open.text} />}</CollapsibleContent>
          </Collapsible>
          </div>
        ))}
      </ItemGroup>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      {proposal && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {proposal.applyAs && (
            // What Accept does, by the repo's context profile.
            <span className="mr-auto flex items-center gap-1 text-xs text-muted-foreground">
              <Icon name={proposal.applyAs === "push" ? "upload" : "call_split"} />
              {proposal.applyAs === "push" ? `Push to ${task.repo.baseRef}` : "Pull request"}
            </span>
          )}
          <Button variant="outline" size="sm" disabled={busy} onClick={() => act("reject")}>
            <Icon name="close" data-icon="inline-start" />
            Reject
          </Button>
          {blocked ? (
            <TooltipProvider delay={0}>
              <Tooltip>
                {/* A disabled button takes no pointer or focus, so the tooltip hangs on what holds it, and the pointer passes through to that. */}
                <TooltipTrigger render={<span tabIndex={0} aria-describedby={reasonId} className="inline-flex rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50 *:pointer-events-none" />}>
                  <Button size="sm" disabled>
                    <Icon name="check" data-icon="inline-start" />
                    Accept
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{blocked}</TooltipContent>
                <span id={reasonId} className="sr-only">
                  {blocked}
                </span>
              </Tooltip>
            </TooltipProvider>
          ) : (
            <Button size="sm" disabled={busy} onClick={() => act("approve")}>
              <Icon name="check" data-icon="inline-start" />
              Accept
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

/** One task in full, taking over the panel: where it stands, what it's asking, what it changed, and every step. */
export function TaskDetail({ taskId, onBack }: { taskId: string; onBack: () => void }) {
  const [task, setTask] = useState<TaskView | null>(null);
  const [trace, setTrace] = useState<TaskTraceEntry[]>([]);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { refresh: refreshNeedsYou } = useNeedsYou();

  const load = useCallback(() => {
    api.task(taskId).then(
      (r) => {
        setTask(r.task);
        setTrace(r.trace);
      },
      () => setMissing(true),
    );
  }, [taskId]);
  const live = task ? isTaskActive(task.state) || task.stopping : true;
  usePolling(load, live ? 2_500 : 15_000);

  const changed = (next: TaskView) => {
    setTask(next);
    refreshNeedsYou();
    load();
  };
  const act = (run: () => Promise<TaskView>) => {
    setBusy(true);
    setProblem(null);
    run()
      .then(changed, (err: unknown) => setProblem(wordsFor(err)))
      .finally(() => setBusy(false));
  };

  const run = useMemo(() => {
    if (!task) return { steps: [], marks: [] };
    const { steps, marks } = traceOf(trace, task.state);
    return runOf(steps, marks);
  }, [task, trace]);
  const proposed = trace.some((entry) => entry.event.type === "proposal");

  return (
    <div className="flex min-h-0 flex-1 flex-col text-sm">
      <div className="flex items-center gap-2 border-b p-2">
        <Button variant="ghost" size="icon-sm" aria-label="Back to the conversation's things" onClick={onBack}>
          <Icon name="arrow_back" />
        </Button>
        {task && <TaskOrb state={task.state} progress={task.progress} stopping={task.stopping} />}
        <h3 className="min-w-0 flex-1 truncate font-medium">{task?.title ?? (missing ? "Task" : "")}</h3>
        {task && <GamingMark task={task} />}
        {task && !isTaskEnded(task.state) && task.state !== "planned" && (
          <Button variant="ghost" size="sm" disabled={busy || task.stopping} onClick={() => act(() => api.taskAction(task.id, "stop"))}>
            <Icon name={task.stopping ? "hourglass_top" : "stop"} data-icon="inline-start" />
            {task.stopping ? "Stopping" : "Stop"}
          </Button>
        )}
      </div>

      {missing && !task ? (
        <p className="p-3 text-muted-foreground">That task isn't here any more.</p>
      ) : task ? (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <ContextChip context={task.context} />
            {task.elapsedMs !== null && <span>{formatRunDuration(task.elapsedMs)}</span>}
            <span title={task.repo.remote}>{repoName(task.repo)}</span>
          </div>
          {(task.progress || task.spentUsd !== null) && (
            <div className="flex flex-col gap-2">
              {task.progress && !isTaskEnded(task.state) && <Steps progress={task.progress} />}
              {task.spentUsd !== null && <SpendBar spent={task.spentUsd} cap={task.spendCapUsd} />}
            </div>
          )}

          {task.waiting?.kind === "question" && (
            <TaskQuestion
              key={`${task.id}:${task.updatedAt}`}
              question={task.waiting.question}
              permission={task.waiting.permission}
              expiresInMs={task.waiting.expiresInMs}
              scope={task.projectTag ?? "this project"}
              busy={busy}
              onAnswer={(answer) => act(() => api.answerTask(task.id, answer))}
            />
          )}

          {task.waiting?.kind === "monitor" && (
            <MonitorHold
              hold={task.waiting}
              busy={busy}
              onGoOn={() =>
                act(async () => {
                  await releaseHold(task.id);
                  return (await api.task(task.id)).task;
                })
              }
            />
          )}

          {task.outcome && isTaskEnded(task.state) && <p className={`whitespace-pre-wrap wrap-anywhere ${task.state === "failed" ? "text-destructive" : ""}`}>{task.outcome}</p>}
          {task.resultUrl && (
            <a href={task.resultUrl} target="_blank" rel="noreferrer noopener" className="flex items-center gap-1 text-primary underline-offset-4 hover:underline">
              <Icon name="open_in_new" />
              {task.resultUrl.includes("/pull/") ? "Pull request" : "Commit"}
            </a>
          )}

          {problem && (
            <p role="alert" className="text-destructive">
              {problem}
            </p>
          )}

          {(proposed || task.waiting?.kind === "proposal") && <Changes key={`${task.id}:${task.state}`} task={task} waitingFiles={task.waiting?.kind === "proposal" ? task.waiting.files : null} onChange={changed} />}

          <section aria-label="Steps" className="flex flex-col gap-2">
            {run.steps.length || run.marks.length ? <RunTrace steps={run.steps} marks={run.marks} live={isTaskActive(task.state) || task.state === "needs_you"} defaultOpen /> : <p className="text-muted-foreground">{task.state === "planned" ? task.plan.join(" · ") : "Starting."}</p>}
          </section>
        </div>
      ) : null}
    </div>
  );
}
