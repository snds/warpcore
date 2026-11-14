import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Button, Collapsible, CollapsibleContent, CollapsibleTrigger, Icon, Item, ItemContent, ItemGroup, ItemMain, ItemMedia, ItemTitle, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@unicron/ui";
import { type FileChange, isTaskActive, isTaskEnded, splitDiff, type TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { taskPath } from "../chat/route";
import { goBack, navigate } from "../shell/navigation";
import { wordsFor } from "./task-block";
import { TaskOrb } from "./task-status";
import { useNeedsYou, usePolling } from "./tasks-state";

const CHANGE_ICON = { added: "add", modified: "edit", deleted: "subtract", renamed: "folder--move-to" } as const;
const CHANGE_WORD = { added: "Added", modified: "Changed", deleted: "Deleted", renamed: "Renamed" } as const;

/** One file's part of the diff, with added and removed lines marked by more than colour. */
function DiffText({ text }: { text: string }) {
  const lines = text.split("\n").filter((line, at, all) => !(at === all.length - 1 && line === ""));
  return (
    <pre aria-label="Diff" className="mt-1 overflow-x-auto rounded-md border bg-muted/40 py-1 font-mono text-xs leading-relaxed">
      {lines.map((line, at) => {
        const meta = /^(diff --git|index |--- |\+\+\+ |new file mode|deleted file mode|similarity|rename (from|to))/.test(line);
        const tone = meta ? "text-muted-foreground" : line.startsWith("@@") ? "text-foreground" : line.startsWith("+") ? "bg-success-surface" : line.startsWith("-") ? "bg-destructive/10" : "";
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
export function Changes({ task, waitingFiles, onChange, file = null }: { task: TaskView; waitingFiles: FileChange[] | null; onChange: (task: TaskView) => void; /** The file whose diff starts open. */ file?: string | null }) {
  const [diff, setDiff] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(file);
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
          <div key={file.path}>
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
                  <Icon name={shown === file.path ? "chevron--up" : "chevron--down"} />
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
              <Icon name={proposal.applyAs === "push" ? "upload" : "branch"} />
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
                    <Icon name="checkmark" data-icon="inline-start" />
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
              <Icon name="checkmark" data-icon="inline-start" />
              Accept
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * A task's changes as a screen of their own, `/tasks/<id>/review`: the files, a file's diff, and
 * Accept or Reject. Once either is done the task has ended, and the screen goes back to it.
 * `file` is the path whose diff starts open.
 */
export function TaskReview({ taskId, layout, file }: { taskId: string; layout: "page" | "beside"; file?: string }) {
  const [task, setTask] = useState<TaskView | null>(null);
  const [missing, setMissing] = useState(false);
  const { refresh: refreshNeedsYou } = useNeedsYou();

  const load = useCallback(() => {
    api.task(taskId).then(
      (r) => setTask(r.task),
      () => setMissing(true),
    );
  }, [taskId]);
  const live = task ? isTaskActive(task.state) || task.stopping : true;
  usePolling(load, live ? 2_500 : 15_000);

  const toTask = () => goBack(taskPath(taskId));
  const decided = (next: TaskView) => {
    setTask(next);
    refreshNeedsYou();
    // Decided: there's nothing left to review, so the task itself takes the screen's place.
    if (isTaskEnded(next.state)) navigate(taskPath(taskId), { replace: true });
  };
  const waitingFiles = task?.waiting?.kind === "proposal" ? task.waiting.files : null;

  return (
    <div data-review={taskId} data-layout={layout} className="flex min-h-0 flex-1 flex-col text-sm">
      <div className="flex items-center gap-2 border-b p-2">
        <Button variant="ghost" size="icon-sm" aria-label="Back to the task" onClick={toTask}>
          <Icon name="arrow--left" />
        </Button>
        {task && <TaskOrb state={task.state} progress={task.progress} stopping={task.stopping} />}
        <h3 className="min-w-0 flex-1 truncate font-medium">{task?.title ?? (missing ? "Task" : "")}</h3>
      </div>
      {missing && !task ? (
        <p className="p-3 text-muted-foreground">That task isn't here any more.</p>
      ) : task ? (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
          {task.waiting?.kind === "proposal" && task.waiting.summary && <p className="whitespace-pre-wrap wrap-anywhere">{task.waiting.summary}</p>}
          <Changes key={`${task.id}:${task.state}`} task={task} waitingFiles={waitingFiles} onChange={decided} file={file ?? null} />
          <p data-no-changes className="hidden text-muted-foreground only:block">
            This task has no changes to review.
          </p>
        </div>
      ) : null}
    </div>
  );
}
