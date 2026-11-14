import { lazy, Suspense, useMemo, useState } from "react";
import { Button, formatRunDuration, Icon, ItemGroup } from "@unicron/ui";
import { isTaskEnded, type TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { useConversationPanel } from "../chat/panel-state";
import { GamingMark } from "./gaming-mark";
import { PlanCard, Steps, TaskBlockHostProvider, TaskNeedsYouBlock, wordsFor } from "./task-block";
import { FoldedRun, TaskOrb } from "./task-status";
import { useSessionTasks } from "./tasks-state";

// The form, with its chat picker, loads when New task is first pressed, not with the chat.
const NewTaskLayer = lazy(() => import("./new-task").then((m) => ({ default: m.NewTaskLayer })));

/** After this long, a running task shows how long it's been going. */
const SHOW_TIME_AFTER_MS = 10_000;

/** One task, as much of it as there's something to do about. The rest is in its trace. */
export function TaskCard({ task, available, listen = true, onChange }: { task: TaskView; available: boolean; listen?: boolean; onChange: (task: TaskView) => void }) {
  const { setTaskId } = useConversationPanel();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const act = (run: () => Promise<TaskView>) => {
    setBusy(true);
    setProblem(null);
    run()
      .then(onChange, (err: unknown) => setProblem(wordsFor(err)))
      .finally(() => setBusy(false));
  };

  const host = useMemo(() => ({ onChange, listen }), [listen, onChange]);

  if (task.state === "planned")
    return (
      <TaskBlockHostProvider value={host}>
        <PlanCard task={task} available={available} />
      </TaskBlockHostProvider>
    );
  if (isTaskEnded(task.state)) {
    return <FoldedRun state={task.state as "done" | "stopped" | "failed"} title={task.title} elapsedMs={task.elapsedMs} steps={task.stepsDone} onOpen={() => setTaskId(task.id)} />;
  }

  const showTime = task.elapsedMs !== null && task.elapsedMs >= SHOW_TIME_AFTER_MS && task.state !== "needs_you";

  return (
    <div data-task={task.id} data-state={task.state} className={`flex flex-col gap-2 rounded-lg border p-3 ${task.state === "needs_you" ? "border-attention" : ""}`}>
      <div className="flex items-center gap-2">
        <TaskOrb state={task.state} progress={task.progress} stopping={task.stopping} />
        <span className="min-w-0 flex-1 truncate font-medium">{task.title}</span>
        <GamingMark task={task} />
        {showTime && (
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums" aria-hidden>
            {formatRunDuration(task.elapsedMs!)}
          </span>
        )}
        <Button variant="ghost" size="icon-sm" aria-label={task.stopping ? "Stopping" : "Stop task"} disabled={busy || task.stopping} onClick={() => act(() => api.taskAction(task.id, "stop"))}>
          <Icon name={task.stopping ? "hourglass" : "stop--filled"} />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Open task" onClick={() => setTaskId(task.id)}>
          <Icon name="chevron--right" />
        </Button>
      </div>

      {task.progress && task.state === "working" && <Steps progress={task.progress} />}

      <TaskBlockHostProvider value={host}>
        <TaskNeedsYouBlock task={task} />
      </TaskBlockHostProvider>

      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

/** This conversation's tasks. Anything waiting on a person comes first, then what's running, then the rest, folded. */
export function TaskPane({ sessionId }: { sessionId: string }) {
  const { tasks, available, failed, put } = useSessionTasks(sessionId);
  const [adding, setAdding] = useState(false);
  /** Once opened it stays, closed, so what was typed is still there the next time. */
  const [formUsed, setFormUsed] = useState(false);
  const rank = (task: TaskView) => (task.state === "needs_you" ? 0 : task.state === "planned" ? 1 : isTaskEnded(task.state) ? 3 : 2);
  const sorted = [...(tasks ?? [])].sort((a, b) => rank(a) - rank(b));
  const live = sorted.filter((task) => !isTaskEnded(task.state));
  const ended = sorted.filter((task) => isTaskEnded(task.state));

  return (
    <section aria-label="Tasks" className="flex shrink-0 flex-col gap-2 border-b p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Tasks</h3>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setFormUsed(true);
            setAdding(true);
          }}
        >
          <Icon name="add" data-icon="inline-start" />
          New task
        </Button>
      </div>
      {/* The same form the top bar opens, started on this chat. The task it plans opens at its own address. */}
      {formUsed && (
        <Suspense fallback={null}>
          <NewTaskLayer open={adding} onOpenChange={setAdding} sessionId={sessionId} />
        </Suspense>
      )}
      {failed && tasks === null && <p className="text-sm text-muted-foreground">Tasks couldn't be loaded.</p>}
      {live.map((task) => (
        // Only the first question on screen hears Y, N and 1-9.
        <TaskCard key={task.id} task={task} available={available} listen={task.id === live.find((t) => t.waiting?.kind === "question")?.id} onChange={put} />
      ))}
      {ended.length > 0 && (
        <ItemGroup aria-label="Ended tasks">
          {ended.map((task) => (
            <TaskCard key={task.id} task={task} available={available} onChange={put} />
          ))}
        </ItemGroup>
      )}
      {tasks?.length === 0 && <p className="text-sm text-muted-foreground">Coding work, in a sandbox. You check the plan first, and review its changes.</p>}
    </section>
  );
}
