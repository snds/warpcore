import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { Button, buttonVariants, DropdownMenuItem, EmptyState, Icon, IconTile, ListRow, SectionHeader, useAppFrame, type IconName } from "@unicron/ui";
import { useOpenCreate } from "../shell/create";
import { navigate } from "../shell/navigation";
import { forgetTask } from "../tasks/tasks-state";
import { isTaskEnded, type AutomationRun, type ConnectorView, type Project, type Session, type TaskView } from "@warpcore/contracts";
import { expiryWords } from "../shell/connector-expiry";
import { momentWords } from "../automations/words";
import { meta } from "../shell/format";
import { api } from "../chat/api";
import { sessionPath, settingsPath, taskPath, taskReviewPath } from "../chat/route";
import { UNTITLED_CHAT } from "../chat/title";
import { onThisComputer } from "../shell/projects";
import { useViewer } from "../shell/status";
import { setupAnswered } from "./setup-answered";
import { TaskRow } from "../tasks/task-row";
import { RowChevron, RowGroup } from "../shell/row-group";

/** The Ask Row loads apart from the first screen, so a question costs nothing until one waits. */
// The sheet and the Delete ask load when first wanted, so Home's first screen stays light.
const TaskPeek = lazy(() => import("../tasks/task-peek").then((m) => ({ default: m.TaskPeek })));
const DeleteTaskAsk = lazy(() => import("../tasks/task-cancel").then((m) => ({ default: m.DeleteTaskAsk })));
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
  // An approval that didn't reach the server says so on its row and offers it again (IA review FND-0006).
  const [failed, setFailed] = useState(false);
  const kindWord = run.outcome === "failed" ? `${run.title} couldn't run` : run.outcome === "asked" ? "Check-in" : run.outcome === "reminded" ? "Reminder" : "Scheduled task";
  const open = run.outcome === "started" && run.taskId ? taskPath(run.taskId) : run.outcome === "asked" && run.sessionId ? sessionPath(run.sessionId) : null;
  const approve = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await api.approveAutomation(run.automationId);
      onDone(run.id);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  return (
    <ListRow
      role="listitem"
      data-reminder={run.id}
      title={run.outcome === "needs_approval" ? run.title : run.message}
      meta={meta(kindWord, run.outcome === "needs_approval" && (failed ? "your OK didn't go through" : "needs your OK to run"), momentWords(run.at))}
      action={
        run.outcome === "needs_approval" ? (
          <Button size="sm" loading={busy} aria-label={`${failed ? "Try again" : "Approve"}: ${run.title}`} onClick={() => void approve()}>
            {failed ? "Try again" : "Approve"}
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

/**
 * A connector's sign-in that is running out, or has: one row here and on Settings › Connectors, not a banner on every
 * page (Sean, 2026-12-22). One that has run out can't be put off, because what it does has stopped.
 */
function ConnectorRow({ connector, phone, onLater }: { connector: ConnectorView; phone: boolean; onLater: () => void }) {
  const verb = connector.canConnect ? "Reconnect" : "Open";
  const href = settingsPath("connectors");
  return (
    <ListRow
      role="listitem"
      data-connector-expiry={connector.id}
      title={expiryWords(connector).replace(/\.$/, "")}
      meta={connector.usedBy}
      href={phone ? href : undefined}
      action={
        phone ? (
          <RowChevron />
        ) : (
          <span className="flex items-center gap-2">
            {connector.state === "expiring" && (
              <Button variant="ghost" size="sm" aria-label={`Not now: ${connector.name}`} onClick={onLater}>
                Not now
              </Button>
            )}
            <a href={href} aria-label={`${verb}: ${connector.name}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
              {verb}
            </a>
          </span>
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
  connector = null,
  onConnectorLater = () => {},
  setup,
}: {
  tasks: readonly TaskView[];
  projects: readonly Project[];
  /** Reminders that went off and haven't been seen. */
  reminders?: readonly AutomationRun[];
  onReminderDone?: (id: string) => void;
  /** Chats whose newest word is an ask form waiting on the person (audit G4). They sit in Needs you. */
  asking?: readonly Session[];
  /** A connector whose sign-in is running out or has, if any, and its Not now. */
  connector?: ConnectorView | null;
  onConnectorLater?: () => void;
  /** The setup list, which stands after Working as the page review draws it. */
  setup?: ReactNode;
}) {
  const { phone } = useAppFrame();
  const [doneOpen, setDoneOpen] = useState(false);
  // A task opened here (a side sheet, or the whole screen on a phone), and one asked to be deleted.
  const [peeking, setPeeking] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<TaskView | null>(null);

  const grouped = useMemo(() => {
    const out: Record<BoardGroup, TaskView[]> = { needs: [], working: [], review: [], coming: [], done: [] };
    for (const task of tasks) out[boardGroupOf(task)].push(task);
    // What has waited longest first; everything else, the newest change first.
    out.needs.sort((a, b) => (a.updatedAt ?? "").localeCompare(b.updatedAt ?? ""));
    for (const g of ["working", "review", "coming", "done"] as const) out[g].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
    return out;
  }, [tasks]);
  const nameOf = (id: string | null | undefined) => (id ? projects.find((p) => p.id === id)?.name : undefined);

  // On a phone a row opens by a tap and ends in a chevron; a desktop row keeps its one button (page review, Home).
  const rowOf = (task: TaskView, group: BoardGroup) => {
    const project = nameOf(task.projectId);
    const go = actionFor(task, group);
    const row = (
      <TaskRow
        key={task.id}
        quiet
        task={task}
        project={project}
        href={phone ? go.href : taskPath(task.id)}
        // A row that only opens (Working, Coming up, Done) opens here, in the sheet; Reply and Review keep their screens.
        onOpen={go.label === "Open" ? () => setPeeking(task.id) : undefined}
        // The same things the Tasks page offers on a row (Sean, 2026-11-29): open it, its chat, and Delete once it ended.
        menu={
          <>
            <DropdownMenuItem onClick={() => setPeeking(task.id)}>
              <Icon name="arrow--right" />
              Open
            </DropdownMenuItem>
            {task.sessionId && (
              <DropdownMenuItem onClick={() => navigate(sessionPath(task.sessionId!))}>
                <Icon name="chat" />
                Open chat
              </DropdownMenuItem>
            )}
            {isTaskEnded(task.state) && (
              <DropdownMenuItem variant="destructive" onClick={() => setDeleting(task)}>
                <Icon name="trash-can" />
                Delete
              </DropdownMenuItem>
            )}
          </>
        }
        action={
          phone ? (
            <RowChevron />
          ) : (
            <a href={go.href} className={buttonVariants({ variant: "secondary", size: "sm" })}>
              {go.label}
            </a>
          )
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
  };

  // Review joins Needs you: a change to look over is one more thing waiting on the person (page review, shared fix 10).
  const needs = [...grouped.needs, ...grouped.review];
  // Nothing waits, runs or is coming: Home leads with the ways to start, and anything Done stays folded under them
  // (Sean, 2026-11-29: a Home holding only Done work showed no suggestions).
  const quiet = needs.length + reminders.length + asking.length + (connector ? 1 : 0) + grouped.working.length + grouped.coming.length === 0;

  const done = grouped.done.length > 0 && (
    <section aria-label="Done">
      <SectionHeader collapsible title="Done" open={doneOpen} onOpenChange={setDoneOpen} level={2}>
        <div role="list" aria-label="Done" className="row-group">
          {grouped.done.map((task) => rowOf(task, "done"))}
        </div>
      </SectionHeader>
    </section>
  );

  const layers = (peeking || deleting) && (
    <Suspense fallback={null}>
      <TaskPeek task={tasks.find((t) => t.id === peeking) ?? null} onOpenChange={(open) => !open && setPeeking(null)} />
      <DeleteTaskAsk
        task={deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        onDeleted={(gone) => {
          setDeleting(null);
          if (gone.id === peeking) setPeeking(null);
          forgetTask(gone.id, gone.sessionId ?? null);
        }}
      />
    </Suspense>
  );

  if (quiet)
    return (
      <HomeEmpty setup={setup}>
        {done}
        {layers}
      </HomeEmpty>
    );

  return (
    <section aria-label="All tasks" className="flex flex-col gap-6">
      {needs.length + reminders.length + asking.length + (connector ? 1 : 0) > 0 && (
        <RowGroup label="Needs you" title="Needs you">
          {reminders.map((run) => (
            <ReminderRow key={run.id} run={run} onDone={onReminderDone} />
          ))}
          {asking.map((chat) => (
            <ListRow
              key={chat.id}
              role="listitem"
              data-asking={chat.id}
              metaStyle="plain"
              href={phone ? sessionPath(chat.id) : undefined}
              title={chat.title?.trim() || UNTITLED_CHAT}
              meta={meta(nameOf(chat.projectId), "has a question for you")}
              leading={<Icon name="warning--alt" label="Needs you" />}
              action={
                phone ? (
                  <RowChevron />
                ) : (
                  <a href={sessionPath(chat.id)} aria-label={`Answer: ${chat.title?.trim() || UNTITLED_CHAT}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                    Answer
                  </a>
                )
              }
            />
          ))}
          {needs.map((task) => rowOf(task, boardGroupOf(task)))}
          {/* Last: work that waits comes before a sign-in that is days away. */}
          {connector && <ConnectorRow connector={connector} phone={phone} onLater={onConnectorLater} />}
        </RowGroup>
      )}

      {grouped.working.length > 0 && (
        <RowGroup label="Working" title="Working">
          {grouped.working.map((task) => rowOf(task, "working"))}
        </RowGroup>
      )}

      {setup}

      {grouped.coming.length > 0 && (
        <RowGroup label="Coming up" title="Coming up">
          {grouped.coming.map((task) => rowOf(task, "coming"))}
        </RowGroup>
      )}

      {done}
      {layers}
    </section>
  );
}

const NewAutomation = lazy(() => import("../automations/new-automation").then((m) => ({ default: m.NewAutomation })));

/**
 * Home with nothing on its board (visual QA, 2026-11-29: Home had almost nothing to show). The setup list while it
 * lasts, then the coverage canvas's empty state, centred ("Nothing needs you"), then a Try group: the ways to start,
 * each one tap from here.
 */
function HomeEmpty({ setup, children }: { setup?: ReactNode; children?: ReactNode }) {
  const { phone } = useAppFrame();
  const openCreate = useOpenCreate();
  const [reminding, setReminding] = useState(false);
  const here = onThisComputer(useViewer());
  const tries: { id: string; icon: IconName; title: string; how: string; run: () => void }[] = [
    here
      ? // The desktop app's own server has nothing to run a task with yet, and says so before the person writes one.
        { id: "task", icon: "task", title: "Plan a task", how: "Write the steps down. Tasks can't run on this computer yet.", run: () => openCreate("task") }
      : { id: "task", icon: "task", title: "Start a task", how: "An agent works on it while you do something else.", run: () => openCreate("task") },
    { id: "doc", icon: "document", title: "New doc", how: "Opens empty, ready to type in. Kept in your Library.", run: () => openCreate("doc") },
    { id: "reminder", icon: "timer", title: "Set a reminder", how: here ? "Warpcore nudges you on this computer." : "Warpcore nudges you here and on your phone.", run: () => setReminding(true) },
    // Get started has this one while it lasts.
    ...(setupAnswered() ? [{ id: "import", icon: "download" as const, title: "Bring in your Claude projects", how: "Chats, artifacts and threads, in one go.", run: () => navigate(settingsPath("imports")) }] : []),
  ];
  return (
    <section aria-label="Nothing needs you" data-home-empty="" className="flex flex-col gap-6">
      {setup}
      <EmptyState size="sm" icon="checkmark--outline" title="Nothing needs you" body="Ask below, or start with one of these." />
      <RowGroup label="Try" title="Try">
        {tries.map((t) => (
          <ListRow
            key={t.id}
            role="listitem"
            data-try={t.id}
            metaStyle="plain"
            title={t.title}
            meta={t.how}
            // A tile, so the visual balances the title and its line (Sean, 2026-11-30).
            leading={<IconTile icon={t.icon} size="m" />}
            onClick={t.run}
            action={phone ? <RowChevron /> : undefined}
          />
        ))}
      </RowGroup>
      {children}
      {reminding && (
        <Suspense fallback={null}>
          <NewAutomation open={reminding} onOpenChange={setReminding} onMade={() => setReminding(false)} />
        </Suspense>
      )}
    </section>
  );
}
