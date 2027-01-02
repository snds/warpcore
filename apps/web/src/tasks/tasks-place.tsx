import { lazy, Suspense, useState, type ReactNode } from "react";
import {
  AppFrameInset,
  AppFramePageHead,
  Banner,
  Button,
  buttonVariants,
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
import { isTaskEnded, type TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { sessionPath, taskPath, TASKS_PATH, taskReviewPath } from "../chat/route";
import { useMonitorEntry } from "../monitor/monitor-state";
import { useOpenCreate } from "../shell/create";
import { count } from "../shell/format";
import { navigate } from "../shell/navigation";
import { useProjects } from "../shell/projects";
import { ALL_PROJECTS, BoardBar } from "./board-bar";
import { wordsFor } from "./task-block";
import { CancelTaskAsk, DeleteTaskAsk } from "./task-cancel";
import type { BoardView } from "./board-view";
import { BoardRow, ChatQuestionOnBoard } from "./board-row";
import { TryAgain } from "./try-again";
import { groupWork, WORK_GROUPS, type WorkSort } from "./work-groups";
import { forgetTask, TASKS_CAP, useNeedsYou } from "./tasks-state";

// Apart from the first screen: a list needs neither.
const BoardColumns = lazy(() => import("./board-columns").then((m) => ({ default: m.BoardColumns })));
const TaskPeek = lazy(() => import("./task-peek").then((m) => ({ default: m.TaskPeek })));

/** Every task of every project, or one project's (the Board's filter). */
export const inProject = (project: string, task: { projectId: string | null }) => project === ALL_PROJECTS || task.projectId === project;

/** Stop works on anything that hasn't ended or isn't merely planned. */
const stoppable = (task: TaskView) => !isTaskEnded(task.state) && task.state !== "planned";

/**
 * A right swipe's one action: only on a task that waits, and it only opens the screen. Neutral, with
 * the needs-you word: the purple strip for the same task stays on screen while a row is swiped, and
 * one thing never gets two purple shapes (decisions §1).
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
 * the filter and the sort, then Home's groups, what needs the person first, each row saying what happened
 * and offering the one thing to do about it. A row opens the task at its own address. Each row has its menu (Open, Open
 * chat, and Stop or Cancel work), and on a phone its swipes, which run nothing on a full swipe.
 */
export function TasksPlace({ read, project, onProject, sort, onSort, selectedId, view = "list", onView }: { read: TasksRead; project: string; onProject: (project: string) => void; sort: WorkSort; onSort: (sort: WorkSort) => void; selectedId: string | null; view?: BoardView; onView?: (view: BoardView) => void }) {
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
  // Opened from a column, over the Board.
  const [peeking, setPeeking] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);

  const all = read.tasks;
  const capped = (all?.length ?? 0) >= TASKS_CAP;
  const grouped = groupWork((all ?? []).filter((task) => inProject(project, task)), sort);
  // Questions asked in a chat, which no work holds: Home lists them under Needs you, and so does this.
  const asking = sessions.filter((chat) => chat.asking && !chat.archivedAt && inProject(project, chat));
  const every = WORK_GROUPS.map((it) => ({ ...it, tasks: grouped[it.group], chats: it.group === "needs" ? asking : [] }));
  const groups = every.filter((it) => it.tasks.length + it.chats.length > 0);
  const columns = view === "columns";
  const loading = all === null && !read.failed;
  const retry = () => void read.load();

  const act = (task: TaskView, action: "start" | "stop") => {
    setProblem(null);
    return api.taskAction(task.id, action).then(
      (next) => {
        read.put(next);
        refreshNeedsYou();
      },
      (err: unknown) => setProblem(wordsFor(err)),
    );
  };
  const stop = (task: TaskView) => {
    if (!task.stopping) void act(task, "stop");
  };
  const start = (task: TaskView) => {
    setStarting(task.id);
    void act(task, "start").finally(() => setStarting(null));
  };

  // EmptyState keeps its own 16 from the column's edge, so it stands in the section as it is.
  if (all !== null && all.length === 0 && !sessions.some((chat) => chat.asking && !chat.archivedAt) && !read.failed)
    return (
      <section aria-label="Board">
        <EmptyState
          icon="task"
          title="No work yet"
          actionLabel="New chat"
          actionIcon="edit"
          onAction={() => openCreate("chat")}
        />
      </section>
    );

  if (all === null && read.failed)
    return (
      <section aria-label="Board">
        <EmptyState tone="critical" title="Couldn't load the work" body="Check your connection and try again." actionLabel="Try again" onAction={retry} />
      </section>
    );

  // The head's actions: the way into the monitor while it holds anything. A phone pulls to check again, or presses its tab a second time (decisions §8).
  const actions = (
      <>
        {monitor &&
          (phone ? (
            // On a phone the words left "Board" two letters (phone QA, 2026-11-28): the monitor's icon, its count as the mark.
            <FloatButton size="l" icon="security" label="Monitor" mark={{ count: monitor.count, label: `${count(monitor.count)} to review` }} onClick={monitor.review} />
          ) : (
            <Button variant="ghost" size="sm" onClick={monitor.review}>
              {`Monitor · ${count(monitor.count)}`}
            </Button>
          ))}
      </>
  );

  const bar = loading ? undefined : <BoardBar projects={projects} project={project} onProject={onProject} sort={sort} onSort={onSort} view={view} onView={onView} />;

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
          Cancel work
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

  /** The one thing to do about it. `onAnswer`: where a question is answered in the quick look, not on the work's own page. */
  const actionFor = (task: TaskView, lead: ReturnType<typeof leadingFor>, onAnswer?: () => void) => {
    if (task.state === "failed") return <TryAgain task={task} />;
    if (task.state === "planned")
      return (
        <Button variant="secondary" size="sm" loading={starting === task.id} aria-label={`Start: ${task.title}`} onClick={() => start(task)}>
          Start
        </Button>
      );
    if (lead && onAnswer && lead.to === taskPath(task.id))
      return (
        <Button variant="secondary" size="sm" aria-label={`${lead.label}: ${task.title}`} onClick={onAnswer}>
          {lead.label}
        </Button>
      );
    return (
      lead && (
        <a href={lead.to} aria-label={`${lead.label}: ${task.title}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
          {lead.label}
        </a>
      )
    );
  };

  const rowFor = (task: TaskView) => {
    const lead = leadingFor(task);
    const selected = split && task.id === selectedId;
    const row = <BoardRow key={task.id} phone={phone} task={task} project={nameOf(task.projectId)} selected={selected} href={taskPath(task.id)} menu={menuFor(task, phone ? (lead?.label ?? null) : null)} action={actionFor(task, lead)} />;
    if (!phone) return row;
    // A left swipe: Stop, Cancel work on a plan, or Delete on an ended task, each of which asks or can't be undone, so
    // none runs on a full swipe.
    const trailing: SwipeRowAction[] = stoppable(task)
      ? [{ label: "Stop", icon: "stop--filled", tone: "neutral", disabled: task.stopping, onAction: () => stop(task) }]
      : task.state === "planned"
        ? [{ label: "Cancel work", icon: "close", tone: "neutral", onAction: () => setCancelling(task) }]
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
  const empty = <EmptyState icon="task" title="Nothing here yet" />;

  return (
    <section aria-label="Board" aria-busy={loading || undefined} className={columns ? "flex h-full min-h-0 flex-col px-4 pt-8 pb-4" : "flex flex-col pb-6"}>
      <AppFramePageHead bar size={phone ? "md" : "lg"} title="Board" actions={actions} below={bar} />
      {(read.failed || problem) && (
        <AppFrameInset>
          <div className="flex flex-col gap-4 pb-4">
            {read.failed && (
              // The last good list stays under it.
              <Banner
                tone="critical"
                size="compact"
                title="Couldn't load the work."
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
      ) : columns ? (
        <Suspense fallback={null}>
          <BoardColumns groups={every} capped={capped} nameOf={nameOf} onOpen={(task) => setPeeking(task.id)} actionFor={(task) => (task.state === "planned" ? undefined : actionFor(task, leadingFor(task), () => setPeeking(task.id)))} />
        </Suspense>
      ) : groups.length > 0 ? (
        <div className={phone ? "flex flex-col gap-4" : "flex flex-col gap-2"}>
          {groups.map(({ group, title, tasks, chats }) => {
            const list = (
              // A phone's groups are rounded cards (page review, Board on a phone).
              <div role="list" aria-label={title} className={phone ? "mx-4 row-group" : "row-group"}>
                {chats.map((chat) => (
                  <ChatQuestionOnBoard key={chat.id} chat={chat} project={nameOf(chat.projectId)} phone={phone} />
                ))}
                {tasks.map(rowFor)}
              </div>
            );
            const all = tasks.length + chats.length;
            const size = capped ? `${count(all)}+` : all;
            return group === "done" ? (
              // Shut until opened, unless it holds the open task or is all there is: a shut list hid the very row on
              // screen (visual QA, 2026-11-29).
              <SectionHeader key={group} data-board-group={group} inset={phone} title={title} count={size} collapsible defaultOpen={groups.length === 1 || tasks.some((t) => t.id === selectedId)}>
                {list}
              </SectionHeader>
            ) : (
              <div key={group} data-board-group={group}>
                <SectionHeader inset={phone} title={title} count={size} />
                {list}
              </div>
            );
          })}
        </div>
      ) : (
        empty
      )}
      {capped && !loading && (
        <AppFrameInset>
          <p className="pt-4 type-meta text-muted-foreground">Showing the newest {TASKS_CAP}.</p>
        </AppFrameInset>
      )}
      {columns && (
        <Suspense fallback={null}>
          <TaskPeek onBoard task={all?.find((t) => t.id === peeking) ?? null} onOpenChange={(open) => !open && setPeeking(null)} />
        </Suspense>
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
