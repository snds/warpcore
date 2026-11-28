import { lazy, Suspense, useMemo, useState } from "react";
import { Button, buttonVariants, FilterChip, FilterChipGroup, ListRow, NativeSelect, NativeSelectOption, SectionHeader } from "@unicron/ui";
import { isTaskEnded, type AutomationRun, type Project, type Session, type TaskView } from "@warpcore/contracts";
import { momentWords } from "../automations/words";
import { meta } from "../shell/format";
import { api } from "../chat/api";
import { sessionPath, taskPath, taskReviewPath } from "../chat/route";
import { UNTITLED_CHAT } from "../chat/title";
import { TaskRow } from "../tasks/task-row";

/** The Ask Row loads apart from the first screen, so a question costs nothing until one waits. */
const TaskAsk = lazy(() => import("../tasks/task-ask").then((m) => ({ default: m.TaskAsk })));

/** Home's board groups (TH.4), in the order they show. */
export type BoardGroup = "needs" | "working" | "review" | "coming" | "done";
export type BoardShow = "all" | BoardGroup;

export const BOARD_GROUPS: { group: BoardGroup; title: string }[] = [
  { group: "needs", title: "Needs you" },
  { group: "working", title: "Working" },
  { group: "review", title: "To review" },
  { group: "coming", title: "Coming up" },
  { group: "done", title: "Done" },
];

/** No project: tasks in none of the person's listed projects (Unsorted, or none at all). */
export const NO_PROJECT = "none";
const ALL = "all";

/**
 * Where a task sits on the board. A change to look over is To review; any other wait is Needs you.
 * Planned work is Coming up. Ended work is Done.
 */
export function boardGroupOf(task: Pick<TaskView, "state" | "waiting">): BoardGroup {
  if (task.state === "needs_you") return task.waiting?.kind === "proposal" ? "review" : "needs";
  if (task.state === "planned") return "coming";
  if (isTaskEnded(task.state)) return "done";
  return "working";
}

/** The board's tasks for a project filter: one project's, those in no project, or all. */
export function inBoardProject(project: string, task: Pick<TaskView, "projectId">, listed: ReadonlySet<string>): boolean {
  if (project === ALL) return true;
  if (project === NO_PROJECT) return !task.projectId || !listed.has(task.projectId);
  return task.projectId === project;
}

/** The one action a row offers, by its group: answer or reply, review, or open. */
function actionFor(task: TaskView, group: BoardGroup): { label: string; href: string } {
  if (group === "review") return { label: "Review", href: taskReviewPath(task.id) };
  if (group === "needs") return { label: "Reply", href: taskPath(task.id) };
  return { label: "Open", href: taskPath(task.id) };
}

/**
 * Home's board (TH.4, the IA canvas): everything across projects, grouped by state. Chips pick one
 * group, a select picks a project, and Done stays folded until it's opened.
 */
/**
 * An automation run to see (TH.6): a reminder that went off, with Done; a check-in that asked or a task that started,
 * with Open; one waiting for the person's OK, with Approve, which also starts it. Each action clears the row. A failed
 * run says why.
 */
function ReminderRow({ run, onDone }: { run: AutomationRun; onDone: (id: string) => void }) {
  const [busy, setBusy] = useState(false);
  const kindWord = run.outcome === "failed" ? `${run.title} couldn't run` : run.outcome === "asked" ? "Check-in" : run.outcome === "reminded" ? "Reminder" : "Scheduled task";
  const open = run.outcome === "started" && run.taskId ? taskPath(run.taskId) : run.outcome === "asked" && run.sessionId ? sessionPath(run.sessionId) : null;
  const approve = async () => {
    setBusy(true);
    try {
      await api.approveAutomation(run.automationId);
      onDone(run.id);
    } catch {
      setBusy(false);
    }
  };
  return (
    <ListRow
      role="listitem"
      data-reminder={run.id}
      title={run.outcome === "needs_approval" ? run.title : run.message}
      meta={meta(kindWord, run.outcome === "needs_approval" && "needs your OK to run", momentWords(run.at))}
      action={
        run.outcome === "needs_approval" ? (
          <Button size="sm" loading={busy} aria-label={`Approve: ${run.title}`} onClick={() => void approve()}>
            Approve
          </Button>
        ) : open ? (
          <a href={open} aria-label={`Open: ${run.message}`} className={buttonVariants({ variant: "secondary", size: "sm" })} onClick={() => onDone(run.id)}>
            Open
          </a>
        ) : (
          <Button variant="secondary" size="sm" aria-label={`Done: ${run.message}`} onClick={() => onDone(run.id)}>
            Done
          </Button>
        )
      }
    />
  );
}

export function HomeBoard({
  tasks,
  projects,
  reminders = [],
  onReminderDone = () => {},
  asking = [],
}: {
  tasks: readonly TaskView[];
  projects: readonly Project[];
  /** Reminders that went off and haven't been seen. They belong to no project, so a project filter hides them. */
  reminders?: readonly AutomationRun[];
  onReminderDone?: (id: string) => void;
  /** Chats whose newest word is an ask form waiting on the person (audit G4). They sit in Needs you, by their project. */
  asking?: readonly Session[];
}) {
  const [show, setShow] = useState<BoardShow>("all");
  const [project, setProject] = useState(ALL);
  const [doneOpen, setDoneOpen] = useState(false);

  const listed = useMemo(() => new Set(projects.map((p) => p.id)), [projects]);
  const shown = useMemo(() => tasks.filter((t) => inBoardProject(project, t, listed)), [tasks, project, listed]);
  const grouped = useMemo(() => {
    const out: Record<BoardGroup, TaskView[]> = { needs: [], working: [], review: [], coming: [], done: [] };
    for (const task of shown) out[boardGroupOf(task)].push(task);
    // What has waited longest first; everything else, the newest change first.
    out.needs.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    for (const g of ["working", "review", "coming", "done"] as const) out[g].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return out;
  }, [shown]);
  const nameOf = (id: string | null | undefined) => (id ? projects.find((p) => p.id === id)?.name : undefined);
  const shownReminders = project === ALL || project === NO_PROJECT ? reminders : [];
  const shownAsking = asking.filter((s) => project === ALL || (project === NO_PROJECT ? !s.projectId || !listed.has(s.projectId) : s.projectId === project));
  const sizeOf = (group: BoardGroup) => grouped[group].length + (group === "needs" ? shownReminders.length + shownAsking.length : 0);

  const groups = BOARD_GROUPS.filter(({ group }) => (show === "all" ? sizeOf(group) > 0 : group === show));

  return (
    <section aria-label="All tasks" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <FilterChipGroup type="single" label="Show" value={show} onValueChange={(v) => setShow((v as BoardShow) || "all")}>
          <FilterChip value="all">All</FilterChip>
          {BOARD_GROUPS.map(({ group, title }) => (
            <FilterChip key={group} value={group} count={group !== "done" && sizeOf(group) > 0 ? sizeOf(group) : undefined}>
              {title}
            </FilterChip>
          ))}
        </FilterChipGroup>
        <NativeSelect aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)}>
          <NativeSelectOption value={ALL}>All projects</NativeSelectOption>
          {projects.map((p) => (
            <NativeSelectOption key={p.id} value={p.id}>
              {p.name}
            </NativeSelectOption>
          ))}
          <NativeSelectOption value={NO_PROJECT}>No project</NativeSelectOption>
        </NativeSelect>
      </div>

      {groups.length === 0 && <p className="type-body text-text-secondary">{show === "all" ? "Nothing here yet." : "Nothing in this group."}</p>}

      {groups.map(({ group, title }) => {
        const rows = grouped[group];
        const list = (
          <div role="list" aria-label={title}>
            {group === "needs" && shownReminders.map((run) => <ReminderRow key={run.id} run={run} onDone={onReminderDone} />)}
            {group === "needs" &&
              shownAsking.map((chat) => (
                <ListRow
                  key={chat.id}
                  role="listitem"
                  data-asking={chat.id}
                  title={chat.title?.trim() || UNTITLED_CHAT}
                  meta={meta(nameOf(chat.projectId), "has a question for you")}
                  statusMark={{ icon: "warning--alt", label: "Needs you", tone: "needs-you" }}
                  action={
                    <a href={sessionPath(chat.id)} aria-label={`Answer: ${chat.title?.trim() || UNTITLED_CHAT}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                      Answer
                    </a>
                  }
                />
              ))}
            {rows.map((task) => {
              const project = nameOf(task.projectId);
              const action = actionFor(task, group);
              const row = (
                <TaskRow
                  key={task.id}
                  task={task}
                  project={project}
                  href={taskPath(task.id)}
                  action={
                    <a href={action.href} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                      {action.label}
                    </a>
                  }
                />
              );
              // A question is answered right on the board, in one click (Ask Row).
              return task.waiting?.kind === "question" ? (
                <Suspense key={task.id} fallback={row}>
                  <TaskAsk task={task} project={project} />
                </Suspense>
              ) : (
                row
              );
            })}
          </div>
        );
        // Done folds, unless it's the group the chips picked.
        if (group === "done" && show === "all") {
          return (
            <section key={group} aria-label={title}>
              <SectionHeader collapsible title={title} count={rows.length} open={doneOpen} onOpenChange={setDoneOpen} level={2}>
                {list}
              </SectionHeader>
            </section>
          );
        }
        return (
          <section key={group} aria-label={title} className="flex flex-col gap-1">
            <SectionHeader title={title} count={sizeOf(group)} level={2} />
            {list}
          </section>
        );
      })}
    </section>
  );
}
