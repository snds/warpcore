import { useState, type ReactNode } from "react";
import {
  AppFrameInset,
  AppFramePageHead,
  Banner,
  Button,
  DropdownMenuItem,
  EmptyState,
  FloatButton,
  Icon,
  SectionHeader,
  Skeleton,
  SwipeRow,
  useAppFrame,
  type SwipeRowAction,
} from "@unicron/ui";
import { ATTENTION_ORDER, GROUP_LABEL, isTaskEnded, type AttentionGroup, type TaskRunState, type TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { sessionPath, taskPath, TASKS_PATH, taskReviewPath } from "../chat/route";
import { useMonitorEntry } from "../monitor/monitor-banner";
import { useOpenCreate } from "../shell/create";
import { count, meta } from "../shell/format";
import { navigate } from "../shell/navigation";
import { useProjects } from "../shell/projects";
import { ALL_PROJECTS, ProjectChips } from "./project-chips";
import { wordsFor } from "./task-block";
import { CancelTaskAsk, DeleteTaskAsk } from "./task-cancel";
import { TaskRow } from "./task-row";
import { forgetTask, oldestFirst, TASKS_CAP, useNeedsYou } from "./tasks-state";

/** The four groups every state falls in, so their counts add up to all (Warpcore U-15): the head's counts. */
export type Show = "all" | "planned" | "running" | "waiting" | "done";
type Group = Exclude<Show, "all">;

/** Planned: waits for Start. Running: queued, thinking, working, and paused (its row says Paused). Waiting: needs you. Done: done, stopped, failed. */
export function groupOf(state: TaskRunState): Group {
  if (state === "planned") return "planned";
  if (state === "needs_you") return "waiting";
  if (isTaskEnded(state)) return "done";
  return "running";
}

/** Every task of every project, or one project's (the Board's chips). */
export const inProject = (project: string, task: Pick<TaskView, "projectId">) => project === ALL_PROJECTS || task.projectId === project;

/** How many tasks are in each group. The four add up to all. */
export function countsOf(tasks: Pick<TaskView, "state">[]): Record<Show, number> {
  const counts: Record<Show, number> = { all: tasks.length, planned: 0, running: 0, waiting: 0, done: 0 };
  for (const task of tasks) counts[groupOf(task.state)] += 1;
  return counts;
}

/**
 * What needs the person first, the one that has waited longest at the top (as the shell's needs-you
 * block picks it), then the rest, newest change first.
 */
export function orderTasks(tasks: TaskView[]): TaskView[] {
  const waiting = oldestFirst(tasks.filter((t) => t.state === "needs_you"));
  const rest = tasks.filter((t) => t.state !== "needs_you").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id));
  return [...waiting, ...rest];
}

/** A count from a list the server capped: a lower bound, so it takes a plus (U-15). */
const shown = (n: number, capped: boolean) => `${count(n)}${capped ? "+" : ""}`;

/**
 * `Board · 03 running · 01 waiting on you`, then `· 01 planned` when any. `short` (a phone, where the
 * title beside its buttons leaves the line little room) drops what the title already says and what's
 * none: `2 running · 1 needs you`, or `Quiet`.
 */
export function tasksOverline(counts: Record<Show, number>, capped = false, short = false): string {
  if (short) return meta(counts.running > 0 && `${shown(counts.running, capped)} running`, counts.waiting > 0 && `${shown(counts.waiting, capped)} needs you`) || "Quiet";
  return meta(`${shown(counts.running, capped)} running`, `${shown(counts.waiting, capped)} waiting on you`, counts.planned > 0 && `${shown(counts.planned, capped)} planned`);
}

/** Stop works on anything that hasn't ended or isn't merely planned. */
const stoppable = (task: TaskView) => !isTaskEnded(task.state) && task.state !== "planned";

/**
 * A right swipe's one action: only on a task that waits, and it only opens the screen. Neutral, with
 * the needs-you word: the yellow strip for the same task stays on screen while a row is swiped, and
 * one thing never gets two yellow shapes (decisions §1).
 */
export function leadingFor(task: TaskView): { label: string; icon: "arrow--right" | "reply" | "view" | "list--checked"; tone: "needs-you" | "neutral"; to: string } | null {
  if (task.state === "planned") return { label: "Plan", icon: "list--checked", tone: "neutral", to: taskPath(task.id) };
  if (task.state !== "needs_you" || !task.waiting) return null;
  if (task.waiting.kind === "proposal") return { label: "Review", icon: "arrow--right", tone: "neutral", to: taskReviewPath(task.id) };
  if (task.waiting.kind === "question") return { label: "Answer", icon: "reply", tone: "neutral", to: taskPath(task.id) };
  return { label: "Open", icon: "view", tone: "neutral", to: taskPath(task.id) };
}

export type TasksRead = { tasks: TaskView[] | null; failed: boolean; load: () => Promise<unknown>; put: (task: TaskView) => void };

/**
 * The Board (Warpcore canvas, Board; U-15): every task, from every project, in one place. The page head
 * with its counts and New task, the project chips, then the groups, what needs the person first, each
 * row naming its project. A row opens the task at its own address. Each row has its menu (Open, Open
 * chat, and Stop or Cancel task), and on a phone its swipes, which run nothing on a full swipe.
 */
export function TasksPlace({ read, project, onProject, selectedId }: { read: TasksRead; project: string; onProject: (project: string) => void; selectedId: string | null }) {
  const { sessions } = useConversation();
  const projects = useProjects(sessions);
  const nameOf = (id: string | null | undefined) => (id ? projects.find((p) => p.id === id)?.name : undefined);
  const { phone, split } = useAppFrame();
  const openCreate = useOpenCreate();
  const monitor = useMonitorEntry();
  const { refresh: refreshNeedsYou } = useNeedsYou();
  const [problem, setProblem] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<TaskView | null>(null);
  const [deleting, setDeleting] = useState<TaskView | null>(null);

  const all = read.tasks;
  const ordered = all ? orderTasks(all) : null;
  const capped = (all?.length ?? 0) >= TASKS_CAP;
  const counts = countsOf(all ?? []);
  const rows = ordered?.filter((task) => inProject(project, task)) ?? [];
  const loading = all === null && !read.failed;
  const retry = () => void read.load();

  const stop = (task: TaskView) => {
    if (task.stopping) return;
    setProblem(null);
    api.taskAction(task.id, "stop").then(
      (next) => {
        read.put(next);
        refreshNeedsYou();
      },
      (err: unknown) => setProblem(wordsFor(err)),
    );
  };

  // EmptyState keeps its own 16 from the column's edge, so it stands in the section as it is.
  if (all !== null && all.length === 0 && !read.failed)
    return (
      <section aria-label="Board">
        <EmptyState
          icon="task"
          title="No tasks yet"
          body="Give an agent coding work. You check the plan, then review the changes."
          actionLabel="New task"
          actionIcon="add"
          onAction={() => openCreate("task")}
        />
      </section>
    );

  if (all === null && read.failed)
    return (
      <section aria-label="Board">
        <EmptyState tone="critical" title="Tasks couldn't be loaded" body="Check your connection and try again." actionLabel="Try again" onAction={retry} />
      </section>
    );

  // The head's actions: the way into the monitor while it holds anything, and New task. A phone pulls to check again, or presses its tab a second time (decisions §8).
  const actions = (
      <>
        {monitor &&
          (phone ? (
            // On a phone the words left "Board" two letters (phone QA, 2026-11-28): the monitor's icon, its count as the mark.
            <FloatButton size="m" icon="security" label="Monitor" mark={{ count: monitor.count, label: `${count(monitor.count)} to review` }} onClick={monitor.review} />
          ) : (
            <Button variant="ghost" size="sm" onClick={monitor.review}>
              {`Monitor · ${count(monitor.count)}`}
            </Button>
          ))}
        {/* Beside the title, so the chips stand right under it (Mobile 06). */}
        {phone ? (
          // A phone has no create button at its foot (Warpcore canvas, Phone): New task stands here.
          <>
            <FloatButton size="m" icon="add" label="New task" onClick={() => openCreate("task")} />
          </>
        ) : (
          <Button variant="secondary" size="sm" onClick={() => openCreate("task")}>
            New task
          </Button>
        )}
      </>
  );

  const chips = loading || projects.length === 0 ? undefined : <ProjectChips projects={projects} tasks={all ?? []} value={project} onValueChange={onProject} />;

  const menuFor = (task: TaskView, leading: string | null): ReactNode => (
    <>
      {leading !== "Open" && (
        <DropdownMenuItem onClick={() => navigate(taskPath(task.id))}>
          <Icon name="arrow--right" />
          Open
        </DropdownMenuItem>
      )}
      {task.sessionId && (
        <DropdownMenuItem onClick={() => navigate(sessionPath(task.sessionId!))}>
          <Icon name="chat" />
          Open chat
        </DropdownMenuItem>
      )}
      {/* On a phone these are the row's swipes, which SwipeRow lists in this same menu. */}
      {!phone && stoppable(task) && (
        <DropdownMenuItem disabled={task.stopping} onClick={() => stop(task)}>
          <Icon name="stop--filled" />
          Stop
        </DropdownMenuItem>
      )}
      {!phone && task.state === "planned" && (
        <DropdownMenuItem onClick={() => setCancelling(task)}>
          <Icon name="close" />
          Cancel task
        </DropdownMenuItem>
      )}
      {!phone && isTaskEnded(task.state) && (
        <DropdownMenuItem variant="destructive" onClick={() => setDeleting(task)}>
          <Icon name="trash-can" />
          Delete
        </DropdownMenuItem>
      )}
    </>
  );

  const rowFor = (task: TaskView) => {
    const lead = leadingFor(task);
    const selected = split && task.id === selectedId;
    const row = <TaskRow key={task.id} quiet={phone} task={task} project={nameOf(task.projectId)} selected={selected} href={taskPath(task.id)} menu={menuFor(task, phone ? (lead?.label ?? null) : null)} />;
    if (!phone) return row;
    // A left swipe: Stop, Cancel task on a plan, or Delete on an ended task, each of which asks or can't be undone, so
    // none runs on a full swipe.
    const trailing: SwipeRowAction[] = stoppable(task)
      ? [{ label: "Stop", icon: "stop--filled", tone: "neutral", disabled: task.stopping, onAction: () => stop(task) }]
      : task.state === "planned"
        ? [{ label: "Cancel task", icon: "close", tone: "neutral", onAction: () => setCancelling(task) }]
        : isTaskEnded(task.state)
          ? [{ label: "Delete", icon: "trash-can", tone: "neutral", onAction: () => setDeleting(task) }]
          : [];
    // A right swipe only opens the screen: nothing is approved or answered by a swipe.
    const leading: SwipeRowAction | undefined = lead ? { label: lead.label, icon: lead.icon, tone: lead.tone, confirm: true, onReview: () => navigate(lead.to) } : undefined;
    if (!leading && trailing.length === 0) return row;
    return (
      <SwipeRow key={task.id} data-swipe-task={task.id} leading={leading} trailing={trailing}>
        {row}
      </SwipeRow>
    );
  };

  // A project with nothing in it, of the ones its chip picks.
  const empty = <EmptyState icon="task" title="Nothing here yet" body="Tasks you start in this project show here." />;

  return (
    <section aria-label="Board" aria-busy={loading || undefined} className="flex flex-col pb-6">
      <AppFramePageHead bar size={phone ? "md" : "lg"} // No counts over a phone's title (page review, shared fix 3): the groups say it.
        overline={loading || phone ? undefined : tasksOverline(counts, capped, phone)} title="Board" actions={actions} below={chips} />
      {(read.failed || problem) && (
        <AppFrameInset>
          <div className="flex flex-col gap-4 pb-4">
            {read.failed && (
              // The last good list stays under it.
              <Banner
                tone="critical"
                size="compact"
                title="Tasks couldn't be loaded."
                action={
                  <Button variant="secondary" size="sm" onClick={retry}>
                    Try again
                  </Button>
                }
              />
            )}
            {problem && (
              <p role="alert" className="type-caption text-critical-text">
                {problem}
              </p>
            )}
          </div>
        </AppFrameInset>
      )}
      {loading ? (
        <AppFrameInset>
          <div className="flex flex-col gap-5 py-5">
            {Array.from({ length: 5 }, (_, n) => (
              <Skeleton key={n} variant="row" />
            ))}
          </div>
        </AppFrameInset>
      ) : rows.length > 0 && rows.every((t) => t.work) ? (
        // T1.5: the Board. All, grouped by attention, what needs the person first; Done shut until opened (D.1), but see below.
        <div className={phone ? "flex flex-col gap-4" : "flex flex-col gap-2"}>
          {boardGroups(rows).map(({ group, tasks }, _at, groups) => {
            const list = (
              // A phone's groups are rounded cards (page review, Board on a phone).
              <div role="list" aria-label={GROUP_LABEL[group]} className={phone ? "mx-4 row-group" : "row-group"}>
                {tasks.map(rowFor)}
              </div>
            );
            return group === "done" ? (
              <SectionHeader key={group} data-board-group={group} inset={phone} title={GROUP_LABEL[group]} collapsible
                // Shut until opened, unless it holds the open task or is all there is: a list that reads only
                // "1 finished" hid the very row on screen (visual QA, 2026-11-29).
                defaultOpen={groups.length === 1 || tasks.some((t) => t.id === selectedId)}
                summary={`${count(tasks.length)} finished`}>
                {list}
              </SectionHeader>
            ) : (
              <div key={group} data-board-group={group}>
                <SectionHeader inset={phone} title={GROUP_LABEL[group]} />
                {list}
              </div>
            );
          })}
        </div>
      ) : rows.length > 0 ? (
        <div role="list" aria-label="Tasks" className={phone ? "mx-4 row-group" : "row-group"}>
          {rows.map(rowFor)}
        </div>
      ) : (
        empty
      )}
      {capped && !loading && (
        <AppFrameInset>
          <p className="pt-4 type-meta text-muted-foreground">Showing the newest {TASKS_CAP}.</p>
        </AppFrameInset>
      )}
      <CancelTaskAsk
        task={cancelling}
        onOpenChange={(open) => !open && setCancelling(null)}
        onCancelled={(ended) => {
          setCancelling(null);
          read.put(ended);
        }}
      />
      <DeleteTaskAsk
        task={deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        onDeleted={(gone) => {
          setDeleting(null);
          forgetTask(gone.id, gone.sessionId ?? null);
          if (gone.id === selectedId) navigate(TASKS_PATH);
        }}
      />
    </section>
  );
}

/**
 * The Board's groups (T1.5): the six attention groups in order, only those with tasks, each keeping the list's
 * own order (what has waited longest first, then the newest change).
 */
export function boardGroups(tasks: TaskView[]): { group: AttentionGroup; tasks: TaskView[] }[] {
  return ATTENTION_ORDER.map((group) => ({ group, tasks: tasks.filter((t) => t.work?.group === group) })).filter((g) => g.tasks.length > 0);
}
