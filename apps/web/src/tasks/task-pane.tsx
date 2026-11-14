import { useState } from "react";
import { Button, formatRunDuration, Icon, Input, ItemGroup, Progress, Textarea } from "@unicron/ui";
import { isTaskEnded, type TaskView } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { useConversationPanel } from "../shell/list-panel";
import { ContextChip } from "./context-chip";
import { MonitorHold, releaseHold } from "./monitor-hold";
import { GamingMark } from "./gaming-mark";
import { type PromptAnswer, TaskQuestion } from "./task-question";
import { FoldedRun, stepsDone, TaskOrb } from "./task-status";
import { useSessionTasks } from "./tasks-state";

export const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");

/** After this long, a running task shows how long it's been going. */
const SHOW_TIME_AFTER_MS = 10_000;

const REPO_KEY = "warpcore.taskRepo";
function rememberedRepo(): { remote: string; baseRef: string } {
  try {
    const saved = JSON.parse(localStorage.getItem(REPO_KEY) ?? "null") as { remote?: unknown; baseRef?: unknown } | null;
    if (saved && typeof saved.remote === "string" && typeof saved.baseRef === "string") return { remote: saved.remote, baseRef: saved.baseRef };
  } catch {
    // Not remembered: it starts empty.
  }
  return { remote: "", baseRef: "main" };
}
function rememberRepo(repo: { remote: string; baseRef: string }) {
  try {
    localStorage.setItem(REPO_KEY, JSON.stringify(repo));
  } catch {
    // Typed again next time.
  }
}

/** Where a task works, in a few characters: `snds/warpcore · main`. */
export function repoName(repo: { remote: string; baseRef: string }) {
  const path = repo.remote.replace(/^https:\/\/[^/]+\//, "").replace(/\.git$/, "");
  return `${path} · ${repo.baseRef}`;
}

function NewTask({ sessionId, last, onMade, onCancel }: { sessionId: string; last: TaskView | undefined; onMade: (task: TaskView) => void; onCancel: () => void }) {
  const start = last ? last.repo : rememberedRepo();
  const [instructions, setInstructions] = useState("");
  const [remote, setRemote] = useState(start.remote);
  const [baseRef, setBaseRef] = useState(start.baseRef);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!instructions.trim() || !remote.trim()) return;
    setBusy(true);
    setProblem(null);
    const repo = { remote: remote.trim(), baseRef: baseRef.trim() || "main" };
    api
      .createTask(sessionId, { instructions: instructions.trim(), repo, policy: "auto", urgent: false })
      .then(
        (task) => {
          rememberRepo(repo);
          onMade(task);
        },
        (err: unknown) => setProblem(wordsFor(err)),
      )
      .finally(() => setBusy(false));
  };

  return (
    <form aria-label="New task" onSubmit={submit} className="flex flex-col gap-2 rounded-lg border p-3">
      <div className="*:w-full">
        <Textarea aria-label="What should it do?" placeholder="What should it do?" rows={3} maxLength={100_000} autoFocus value={instructions} onChange={(e) => setInstructions(e.target.value)} />
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="min-w-40 flex-[3] *:w-full">
          <Input aria-label="Repo" placeholder="https://github.com/you/repo.git" inputMode="url" autoComplete="off" spellCheck={false} value={remote} onChange={(e) => setRemote(e.target.value)} />
        </div>
        <div className="min-w-24 flex-1 *:w-full">
          <Input aria-label="Branch" placeholder="main" autoComplete="off" spellCheck={false} value={baseRef} onChange={(e) => setBaseRef(e.target.value)} />
        </div>
      </div>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy || !instructions.trim() || !remote.trim()}>
          <Icon name="list--checked" data-icon="inline-start" />
          Plan
        </Button>
      </div>
    </form>
  );
}

/** The plan, to check and change before anything runs. It waits for Start, however long that takes. */
function PlanCard({ task, available, onChange }: { task: TaskView; available: boolean; onChange: (task: TaskView) => void }) {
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

/** One task, as much of it as there's something to do about. The rest is in its trace. */
/** A cell per step of the plan. */
export function Steps({ progress }: { progress: NonNullable<TaskView["progress"]> }) {
  const steps = stepsDone(progress);
  // Unicron cuts a segmented bar into 32 cells unless told, so the count is passed with the bar.
  return <Progress aria-label="Steps" value={steps.value} max={steps.max} variant={steps.variant} segments={steps.variant === "segmented" ? steps.max : undefined} getAriaValueText={steps.text} />;
}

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

  if (task.state === "planned") return <PlanCard task={task} available={available} onChange={onChange} />;
  if (isTaskEnded(task.state)) {
    return <FoldedRun state={task.state as "done" | "stopped" | "failed"} title={task.title} elapsedMs={task.elapsedMs} steps={task.stepsDone} onOpen={() => setTaskId(task.id)} />;
  }

  const showTime = task.elapsedMs !== null && task.elapsedMs >= SHOW_TIME_AFTER_MS && task.state !== "needs_you";
  const waiting = task.waiting;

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

      {waiting?.kind === "question" && (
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

      {waiting?.kind === "monitor" && (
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

      {waiting?.kind === "proposal" && (
        <div className="flex items-center gap-2 text-sm">
          <span className="inline-flex text-muted-foreground">
            <Icon name="compare" />
          </span>
          <span className="min-w-0 flex-1">
            {waiting.files.length} {waiting.files.length === 1 ? "file" : "files"} changed
          </span>
          <Button size="sm" onClick={() => setTaskId(task.id)}>
            Review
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

/** This conversation's tasks. Anything waiting on a person comes first, then what's running, then the rest, folded. */
export function TaskPane({ sessionId }: { sessionId: string }) {
  const { tasks, available, failed, put } = useSessionTasks(sessionId);
  const [adding, setAdding] = useState(false);
  const rank = (task: TaskView) => (task.state === "needs_you" ? 0 : task.state === "planned" ? 1 : isTaskEnded(task.state) ? 3 : 2);
  const sorted = [...(tasks ?? [])].sort((a, b) => rank(a) - rank(b));
  const live = sorted.filter((task) => !isTaskEnded(task.state));
  const ended = sorted.filter((task) => isTaskEnded(task.state));

  return (
    <section aria-label="Tasks" className="flex shrink-0 flex-col gap-2 border-b p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Tasks</h3>
        {!adding && (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Icon name="add" data-icon="inline-start" />
            New task
          </Button>
        )}
      </div>
      {adding && (
        <NewTask
          sessionId={sessionId}
          last={tasks?.[0]}
          onCancel={() => setAdding(false)}
          onMade={(task) => {
            put(task);
            setAdding(false);
          }}
        />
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
      {tasks?.length === 0 && !adding && <p className="text-sm text-muted-foreground">Coding work, in a sandbox. You check the plan first, and review its changes.</p>}
    </section>
  );
}
