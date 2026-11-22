import { useState, type ReactNode } from "react";
import {
  AppFrameInset,
  AppFramePageHead,
  Banner,
  Button,
  DropdownMenuItem,
  EmptyState,
  FilterChip,
  FilterChipGroup,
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
import { sessionPath, taskPath, taskReviewPath } from "../chat/route";
import { useMonitorEntry } from "../monitor/monitor-banner";
import { useOpenCreate } from "../shell/create";
import { count, meta } from "../shell/format";
import { navigate } from "../shell/navigation";
import type { SectionRefresh } from "../shell/refresh";
import { wordsFor } from "./task-block";
import { CancelTaskAsk } from "./task-cancel";
import { TaskRow } from "./task-row";
import { oldestFirst, TASKS_CAP, useNeedsYou } from "./tasks-state";

/** The chips (Warpcore U-15): All, then the four groups every state falls in, so their counts add up to All. */
export type Show = "all" | "planned" | "running" | "waiting" | "done";
type Group = Exclude<Show, "all">;

export const SHOWS: { value: Show; label: string }[] = [
  { value: "all", label: "All" },
  { value: "planned", label: "Planned" },
  { value: "running", label: "Running" },
  { value: "waiting", label: "Waiting" },
  { value: "done", label: "Done" },
];

/** Planned: waits for Start. Running: queued, thinking, working, and paused (its row says Paused). Waiting: needs you. Done: done, stopped, failed. */
export function groupOf(state: TaskRunState): Group {
  if (state === "planned") return "planned";
  if (state === "needs_you") return "waiting";
  if (isTaskEnded(state)) return "done";
  return "running";
}

export const shows = (show: Show, task: Pick<TaskView, "state">) => show === "all" || groupOf(task.state) === show;

/** How many tasks each chip shows. The four groups add up to All. */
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
 * `Tasks // 03 running // 01 waiting on you`, then `// 01 planned` when any. `short` (a phone) leaves the
 * planned count to its chip, so the line fits one line at 390 px.
 */
export function tasksOverline(counts: Record<Show, number>, capped = false, short = false): string {
  return meta("Tasks", `${shown(counts.running, capped)} running`, `${shown(counts.waiting, capped)} waiting on you`, !short && counts.planned > 0 && `${shown(counts.planned, capped)} planned`);
}

/** The title's count: `/12`, and `/200+` at the cap. */
export const tasksCount = (n: number) => (n >= TASKS_CAP ? `/${count(TASKS_CAP)}+` : `/${count(n)}`);

const WORDS = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
/** The Waiting chip's empty body ends with what runs now, from the real count; nothing at 0 (Mobile 12). */
export function runningSentence(n: number): string | null {
  if (n <= 0) return null;
  if (n === 1) return "One is running now.";
  return `${WORDS[n] ?? n} are running now.`;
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
 * Every task, from every chat, in one list (Warpcore U-15; Mobile 06, Desktop 01): the page head with
 * its counts, the five chips, then the rows, what needs the person first. A row opens the task at
 * its own address. Each row has its menu (Open, Open chat, and Stop or Cancel task), and on a phone
 * its swipes, which run nothing on a full swipe.
 */
export function TasksPlace({ read, show, onShow, selectedId, refresh }: { read: TasksRead; show: Show; onShow: (show: Show) => void; selectedId: string | null; refresh: SectionRefresh }) {
  const { phone, split } = useAppFrame();
  const openCreate = useOpenCreate();
  const monitor = useMonitorEntry();
  const { refresh: refreshNeedsYou } = useNeedsYou();
  const [problem, setProblem] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<TaskView | null>(null);

  const all = read.tasks;
  const ordered = all ? orderTasks(all) : null;
  const capped = (all?.length ?? 0) >= TASKS_CAP;
  const counts = countsOf(all ?? []);
  const rows = ordered?.filter((task) => shows(show, task)) ?? [];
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
      <section aria-label="Tasks">
        <EmptyState
          overline="Tasks // 000"
          title="No tasks yet."
          body="Give an agent coding work. You check the plan, then review the changes."
          action={
            <Button variant="secondary" onClick={() => openCreate("task")}>
              New task
            </Button>
          }
        />
      </section>
    );

  if (all === null && read.failed)
    return (
      <section aria-label="Tasks">
        <EmptyState tone="critical" overline="Tasks" title="Tasks couldn't be loaded." body="Check your connection and try again." actionLabel="Try again" onAction={retry} />
      </section>
    );

  // The head's actions: the way into the monitor while it holds anything, and on a phone the plain twin of pull to refresh.
  const actions =
    monitor || phone ? (
      <>
        {monitor && (
          <Button variant="ghost" size="sm" onClick={monitor.review}>
            {`Monitor // ${count(monitor.count)}`}
          </Button>
        )}
        {/* Beside the title, so the chips stand right under it (Mobile 06). */}
        {phone && <FloatButton size="m" icon="renew" label="Check again" aria-busy={refresh.checking || undefined} onClick={() => void refresh.checkAgain()} />}
      </>
    ) : undefined;

  const chips = loading ? undefined : (
    <FilterChipGroup scroll label="Show" value={show} onValueChange={(next) => onShow(next as Show)}>
      {SHOWS.map(({ value, label }) => (
        <FilterChip key={value} value={value} count={capped ? shown(counts[value], true) : counts[value]}>
          {label}
        </FilterChip>
      ))}
    </FilterChipGroup>
  );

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
    </>
  );

  const rowFor = (task: TaskView) => {
    const lead = leadingFor(task);
    const selected = split && task.id === selectedId;
    const row = <TaskRow key={task.id} task={task} selected={selected} href={taskPath(task.id)} menu={menuFor(task, phone ? (lead?.label ?? null) : null)} />;
    if (!phone) return row;
    // A left swipe: Stop, or Cancel task on a plan, which asks. Neither can be undone, so neither runs on a full swipe.
    const trailing: SwipeRowAction[] = stoppable(task)
      ? [{ label: "Stop", icon: "stop--filled", tone: "neutral", disabled: task.stopping, onAction: () => stop(task) }]
      : task.state === "planned"
        ? [{ label: "Cancel task", icon: "close", tone: "neutral", onAction: () => setCancelling(task) }]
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

  const empty = (() => {
    if (show === "waiting") {
      const sentence = runningSentence(counts.running);
      return (
        <EmptyState
          overline="Waiting // 000"
          title="Nothing waits on you."
          body={["Agents put tasks here when they need a review or a decision.", sentence].filter(Boolean).join(" ")}
          action={
            !phone && counts.running > 0 ? (
              <Button variant="secondary" onClick={() => onShow("running")}>
                Show running
              </Button>
            ) : undefined
          }
        />
      );
    }
    const title = show === "planned" ? "Nothing is planned." : show === "running" ? "Nothing is running." : "Nothing has finished.";
    const label = SHOWS.find((s) => s.value === show)!.label;
    return <EmptyState overline={`${label} // 000`} title={title} />;
  })();

  return (
    <section aria-label="Tasks" aria-busy={loading || undefined} className="flex flex-col pb-6">
      <AppFramePageHead size={phone ? "md" : "lg"} overline={loading ? "Tasks // Loading" : tasksOverline(counts, capped, phone)} title="Tasks" count={loading ? undefined : tasksCount(counts.all)} actions={actions} below={chips} />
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
      ) : rows.length > 0 && show === "all" && rows.every((t) => t.work) ? (
        // T1.5: the Board. All, grouped by attention, what needs the person first; Done shut until opened (D.1).
        <div className="flex flex-col gap-2">
          {boardGroups(rows).map(({ group, tasks }) => {
            const list = (
              <div role="list" aria-label={GROUP_LABEL[group]}>
                {tasks.map(rowFor)}
              </div>
            );
            return group === "done" ? (
              <SectionHeader key={group} data-board-group={group} inset={phone} title={GROUP_LABEL[group]} count={tasks.length} collapsible defaultOpen={false} summary={`${count(tasks.length)} finished`}>
                {list}
              </SectionHeader>
            ) : (
              <div key={group} data-board-group={group}>
                <SectionHeader inset={phone} title={GROUP_LABEL[group]} count={tasks.length} />
                {list}
              </div>
            );
          })}
        </div>
      ) : rows.length > 0 ? (
        <div role="list" aria-label="Tasks">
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

/** Desktop 06: beside an empty Waiting chip, what runs now, so the right column is never blank. */
export function RunningNow({ tasks }: { tasks: TaskView[] }) {
  return (
    <section aria-label="Running now" className="flex flex-col">
      <SectionHeader title="Running now" count={tasks.length} level={2} />
      <div role="list" aria-label="Running now">
        {tasks.map((task) => (
          <TaskRow key={task.id} task={task} href={taskPath(task.id)} />
        ))}
      </div>
    </section>
  );
}
