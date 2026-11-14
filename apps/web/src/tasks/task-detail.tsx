import { useCallback, useMemo, useState } from "react";
import { Button, formatRunDuration, Icon, RunTrace } from "@unicron/ui";
import { isTaskActive, isTaskEnded, type TaskTraceEntry, type TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { useConversationPanel } from "../chat/panel-state";
import { TASKS_PATH } from "../chat/route";
import { goBack } from "../shell/navigation";
import { ContextChip } from "./context-chip";
import { GamingMark } from "./gaming-mark";
import { PlanCard, repoName, Steps, TaskBlockHostProvider, TaskNeedsYouBlock, wordsFor } from "./task-block";
import { Changes } from "./task-review";
import { SpendBar, TaskOrb } from "./task-status";
import { usePolling, useNeedsYou } from "./tasks-state";
import { runOf, traceOf } from "./trace";

/**
 * One task in full: where it stands, its plan to check and start, what it's asking, what it
 * changed, and every step. As a `page` it is `/tasks/<id>`, and its way back is the Tasks list.
 * `beside` it stands in a chat's panel, and its way back is that chat's own things.
 */
export function TaskDetail({ taskId, layout }: { taskId: string; layout: "page" | "beside" }) {
  const [task, setTask] = useState<TaskView | null>(null);
  const [trace, setTrace] = useState<TaskTraceEntry[]>([]);
  const [available, setAvailable] = useState(true);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { refresh: refreshNeedsYou } = useNeedsYou();
  const { setTaskId } = useConversationPanel();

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

  // Whether this server can run tasks at all, which only the list of tasks says. A plan's Start waits on it.
  const planned = task?.state === "planned";
  const sessionId = task?.sessionId;
  const lookAtServer = useCallback(() => {
    if (!sessionId) return;
    api.tasks({ sessionId }).then(
      (r) => setAvailable(r.available),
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
  const host = useMemo(() => ({ onChange: changed, listen: true }), [changed]);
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
  const back = layout === "page" ? () => goBack(TASKS_PATH) : () => setTaskId(null);

  return (
    <div data-layout={layout} className="flex min-h-0 flex-1 flex-col text-sm">
      <div className="flex items-center gap-2 border-b p-2">
        <Button variant="ghost" size="icon-sm" aria-label={layout === "page" ? "Back to Tasks" : "Back to the conversation's things"} onClick={back}>
          <Icon name="arrow--left" />
        </Button>
        {task && <TaskOrb state={task.state} progress={task.progress} stopping={task.stopping} />}
        <h3 className="min-w-0 flex-1 truncate font-medium">{task?.title ?? (missing ? "Task" : "")}</h3>
        {task && <GamingMark task={task} />}
        {task && !isTaskEnded(task.state) && task.state !== "planned" && (
          <Button variant="ghost" size="sm" disabled={busy || task.stopping} onClick={() => act(() => api.taskAction(task.id, "stop"))}>
            <Icon name={task.stopping ? "hourglass" : "stop--filled"} data-icon="inline-start" />
            {task.stopping ? "Stopping" : "Stop"}
          </Button>
        )}
      </div>

      {missing && !task ? (
        <p className="p-3 text-muted-foreground">That task isn't here any more.</p>
      ) : task ? (
        <TaskBlockHostProvider value={host}>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
            {planned ? (
              // The plan's own card says where it works, its cap and its context.
              <PlanCard key={task.id} task={task} available={available} />
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <ContextChip context={task.context} />
                {task.elapsedMs !== null && <span>{formatRunDuration(task.elapsedMs)}</span>}
                <span title={task.repo.remote}>{repoName(task.repo)}</span>
              </div>
            )}
            {(task.progress || task.spentUsd !== null) && (
              <div className="flex flex-col gap-2">
                {task.progress && !isTaskEnded(task.state) && <Steps progress={task.progress} />}
                {task.spentUsd !== null && <SpendBar spent={task.spentUsd} cap={task.spendCapUsd} />}
              </div>
            )}

            <TaskNeedsYouBlock task={task} />

            {task.outcome && isTaskEnded(task.state) && <p className={`whitespace-pre-wrap wrap-anywhere ${task.state === "failed" ? "text-destructive" : ""}`}>{task.outcome}</p>}
            {task.resultUrl && (
              <a href={task.resultUrl} target="_blank" rel="noreferrer noopener" className="flex items-center gap-1 text-primary-text underline-offset-4 hover:underline">
                <Icon name="launch" />
                {task.resultUrl.includes("/pull/") ? "Pull request" : "Commit"}
              </a>
            )}

            {problem && (
              <p role="alert" className="text-destructive">
                {problem}
              </p>
            )}

            {(proposed || task.waiting?.kind === "proposal") && <Changes key={`${task.id}:${task.state}`} task={task} waitingFiles={task.waiting?.kind === "proposal" ? task.waiting.files : null} onChange={changed} />}

            {/* A plan not yet started has no steps taken: its card above is the plan. */}
            {(!planned || run.steps.length > 0 || run.marks.length > 0) && (
              <section aria-label="Steps" className="flex flex-col gap-2">
                {run.steps.length || run.marks.length ? <RunTrace steps={run.steps} marks={run.marks} live={isTaskActive(task.state) || task.state === "needs_you"} defaultOpen /> : <p className="text-muted-foreground">Starting.</p>}
              </section>
            )}
          </div>
        </TaskBlockHostProvider>
      ) : null}
    </div>
  );
}
