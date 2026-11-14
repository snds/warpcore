import { createContext, useContext, useState } from "react";
import { Button, Icon, Input, Progress } from "@unicron/ui";
import type { TaskView } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { useOwnNeedsYou } from "../shell/needs-you";
import { openBeside } from "../shell/navigation";
import { ContextChip } from "./context-chip";
import { MonitorHold, releaseHold } from "./monitor-hold";
import { type PromptAnswer, TaskQuestion } from "./task-question";
import { stepsDone, TaskOrb } from "./task-status";

export const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");

/** Where a task works, in a few characters: `snds/warpcore · main`. */
export function repoName(repo: { remote: string; baseRef: string }) {
  const path = repo.remote.replace(/^https:\/\/[^/]+\//, "").replace(/\.git$/, "");
  return `${path} · ${repo.baseRef}`;
}

/**
 * What stands around a task's block. `onChange` hears the task as an action left it, before the
 * next look at the server. `listen` is false for every question on screen but the first, so one
 * press of Y never answers two tasks.
 */
export type TaskBlockHost = { onChange: (task: TaskView) => void; listen: boolean };

const TaskBlockHostContext = createContext<TaskBlockHost>({ onChange: () => {}, listen: true });
export const TaskBlockHostProvider = TaskBlockHostContext.Provider;
export const useTaskBlockHost = () => useContext(TaskBlockHostContext);

/** A cell per step of the plan. */
export function Steps({ progress }: { progress: NonNullable<TaskView["progress"]> }) {
  const steps = stepsDone(progress);
  // Unicron cuts a segmented bar into 32 cells unless told, so the count is passed with the bar.
  return <Progress aria-label="Steps" value={steps.value} max={steps.max} variant={steps.variant} segments={steps.variant === "segmented" ? steps.max : undefined} getAriaValueText={steps.text} />;
}

/** The plan, to check and change before anything runs. It waits for Start, however long that takes. */
export function PlanCard({ task, available }: { task: TaskView; available: boolean }) {
  const { onChange } = useTaskBlockHost();
  const [steps, setSteps] = useState(task.plan);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const cleaned = steps.map((step) => step.trim()).filter(Boolean);
  const changed = cleaned.join("\n") !== task.plan.join("\n");

  const act = (run: () => Promise<TaskView>) => {
    setBusy(true);
    setProblem(null);
    run()
      .then(onChange, (err: unknown) => setProblem(wordsFor(err)))
      .finally(() => setBusy(false));
  };
  const start = () =>
    act(async () => {
      if (changed) await api.updateTaskPlan(task.id, cleaned);
      return api.taskAction(task.id, "start");
    });

  return (
    <div data-task={task.id} data-state="planned" className="flex flex-col gap-2 rounded-lg border p-3">
      <div className="flex items-center gap-2">
        <TaskOrb state="planned" />
        <span className="min-w-0 flex-1 font-medium wrap-anywhere">{task.title}</span>
      </div>
      <ol aria-label="Plan" className="flex flex-col gap-1">
        {steps.map((step, at) => (
          <li key={at} className="flex items-center gap-2">
            <span className="w-5 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{at + 1}</span>
            <div className="min-w-0 flex-1 *:w-full">
              <Input aria-label={`Step ${at + 1}`} value={step} maxLength={500} disabled={busy} onChange={(e) => setSteps((list) => list.map((s, i) => (i === at ? e.target.value : s)))} />
            </div>
            <Button variant="ghost" size="icon-sm" aria-label={`Remove step ${at + 1}`} disabled={busy || steps.length <= 1} onClick={() => setSteps((list) => list.filter((_, i) => i !== at))}>
              <Icon name="close" />
            </Button>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" disabled={busy || steps.length >= 30} onClick={() => setSteps((list) => [...list, ""])}>
          <Icon name="add" data-icon="inline-start" />
          Step
        </Button>
        <ContextChip context={task.context} />
        <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground" title={task.repo.remote}>
          {repoName(task.repo)} · ${task.spendCapUsd} cap
        </span>
      </div>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      {!available && <p className="text-xs text-muted-foreground">Tasks can't run on this server yet.</p>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => act(() => api.taskAction(task.id, "stop"))}>
          Cancel
        </Button>
        <Button size="sm" disabled={busy || cleaned.length === 0 || !available} onClick={start}>
          <Icon name="play" data-icon="inline-start" />
          Start
        </Button>
      </div>
    </div>
  );
}

/**
 * What a task waits on a person for: its question, the monitor's hold, or its changes to review.
 * Nothing when it waits on nothing. `more` is how many other things wait besides this one; the
 * redesigned block says it after its title (`// +1`), and today's parts have no title to say it in.
 */
export function TaskNeedsYouBlock({ task, more: given }: { task: TaskView; more?: number }) {
  const { onChange, listen } = useTaskBlockHost();
  // This block is the screen's one needs-you while it shows: the shell's top block and strip stand down (Warpcore U-04).
  const own = useOwnNeedsYou(task.waiting ? task.id : null);
  const more = given ?? own.more;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const waiting = task.waiting;
  if (!waiting) return null;

  const act = (run: () => Promise<TaskView>) => {
    setBusy(true);
    setProblem(null);
    run()
      .then(onChange, (err: unknown) => setProblem(wordsFor(err)))
      .finally(() => setBusy(false));
  };

  return (
    <div data-needs-you={waiting.kind} data-more={more || undefined} className="flex flex-col gap-2">
      {waiting.kind === "question" && (
        <TaskQuestion
          key={`${task.id}:${task.updatedAt}`}
          question={waiting.question}
          permission={waiting.permission}
          expiresInMs={waiting.expiresInMs}
          scope={task.projectTag ?? "this project"}
          busy={busy}
          listen={listen}
          onAnswer={(answer: PromptAnswer) => act(() => api.answerTask(task.id, answer))}
        />
      )}

      {waiting.kind === "monitor" && (
        <MonitorHold
          hold={waiting}
          busy={busy}
          onGoOn={() =>
            act(async () => {
              await releaseHold(task.id);
              return (await api.task(task.id)).task;
            })
          }
        />
      )}

      {waiting.kind === "proposal" && (
        <div className="flex items-center gap-2 text-sm">
          <span className="inline-flex text-muted-foreground">
            <Icon name="compare" />
          </span>
          <span className="min-w-0 flex-1">
            {waiting.files.length} {waiting.files.length === 1 ? "file" : "files"} changed
          </span>
          {/* It opens the review. It approves nothing. */}
          <Button size="sm" onClick={() => openBeside("diff", task.id)}>
            Review diff
          </Button>
        </div>
      )}

      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}
