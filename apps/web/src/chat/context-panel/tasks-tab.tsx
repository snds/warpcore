import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { Banner, Button, EmptyState, ListRow, SectionHeader, Skeleton, useAppFrame } from "@unicron/ui";
import { isTaskActive, isTaskEnded, type TaskView } from "@warpcore/contracts";
import { ACTION_WORD, waitingKind } from "../../shell/needs-you";
import { openBeside } from "../../shell/navigation";
import { openTaskBeside } from "./open-task";
import { useRunningTasks } from "../../shell/running";
import { meta } from "../../shell/format";
import { TaskBlockHostProvider, TaskNeedsYouBlock } from "../../tasks/task-block";
import { TaskRow, taskStatusWord } from "../../tasks/task-row";
import { useNeedsYou } from "../../tasks/tasks-state";
import { aliasLabel } from "../auto-alias";
import { taskPath } from "../route";
import { useChatTasks } from "./data";
import { tasksTabRows } from "./state";

// The form, with its chat picker, loads when New task is first pressed, not with the chat.
const NewTaskLayer = lazy(() => import("../../tasks/new-task").then((m) => ({ default: m.NewTaskLayer })));

/** `snds/lockdown` for a repository's address. */
export const repoPath = (remote: string) => remote.replace(/^https?:\/\/[^/]+\//, "").replace(/\.git$/, "");

/** A waiting task as an ordinary row: the trailing button opens what it waits for (decisions §2). */
function WaitingRow({ task }: { task: TaskView }) {
  const kind = waitingKind(task);
  const running = isTaskActive(task.state) && !task.stopping;
  return (
    <ListRow
      role="listitem"
      data-task={task.id}
      data-state={task.state}
      metaStyle="plain"
      href={taskPath(task.id)}
      title={task.title}
      meta={meta(aliasLabel(task.alias), task.repo && repoPath(task.repo.remote))}
      status={taskStatusWord(task)}
      tone={running ? "live" : "neutral"}
      action={
        <Button variant="secondary" size="sm" onClick={() => openBeside(kind === "review" ? "diff" : "task", task.id)}>
          {ACTION_WORD[kind]}
        </Button>
      }
    />
  );
}

/** Which chats have their Ended section open. Kept while the app runs, so a task opened beside the chat and closed again
 * comes back to its row, where focus returns. */
const endedOpenIn = new Set<string>();

function Rows({ label, children, beside = true }: { label: string; children: ReactNode; beside?: boolean }) {
  return (
    <div role="list" aria-label={label} className="flex flex-col" onClick={beside ? openTaskBeside : undefined}>
      {children}
    </div>
  );
}

/** The panel's Tasks tab (Warpcore U-09): what waits on the person, this chat's tasks, and what runs elsewhere. */
export function TasksTab({ sessionId }: { sessionId: string }) {
  const { tasks, available, failed, reload, put } = useChatTasks();
  const { tasks: waitingAnywhere } = useNeedsYou();
  const { running } = useRunningTasks(true);
  const [adding, setAdding] = useState(false);
  const [endedOpen, setEndedOpenState] = useState(() => endedOpenIn.has(sessionId));
  const setEndedOpen = (next: boolean) => {
    if (next) endedOpenIn.add(sessionId);
    else endedOpenIn.delete(sessionId);
    setEndedOpenState(next);
  };
  /** Once opened it stays, closed, so what was typed is still there the next time. */
  const [formUsed, setFormUsed] = useState(false);
  const rows = useMemo(() => tasksTabRows(sessionId, tasks ?? [], [...waitingAnywhere, ...(running?.tasks ?? [])]), [running, sessionId, tasks, waitingAnywhere]);
  const host = useMemo(() => ({ onChange: put, listen: true }), [put]);
  // On a phone the waiting state is the yellow strip (decisions §1.3): the sheet lists what waits as ordinary rows,
  // as the drawn context sheet (chat workspace M2) does, and no block opens it.
  const { layout } = useAppFrame();
  const compact = layout === "phone" || layout === "rail";
  const block = compact ? null : rows.block;
  const waitingRows = compact && rows.block ? [rows.block, ...rows.waiting] : rows.waiting;

  const newTask = () => {
    setFormUsed(true);
    setAdding(true);
  };
  const startButton = (
    <Button variant="ghost" size="sm" onClick={newTask}>
      New task
    </Button>
  );

  let body: ReactNode;
  if (tasks === null && failed) {
    body = <EmptyState tone="critical" overline="Tasks" title="Tasks couldn't be loaded." body="Check your connection, then try again." actionLabel="Try again" onAction={reload} />;
  } else if (tasks === null) {
    body = (
      <div role="group" aria-busy="true" aria-label="Loading tasks" className="flex flex-col gap-5">
        <Skeleton variant="row" />
        <Skeleton variant="row" />
        <Skeleton variant="row" />
      </div>
    );
  } else {
    const empty = tasks.length === 0;
    const open = rows.here.filter((task) => !isTaskEnded(task.state));
    const ended = rows.here.filter((task) => isTaskEnded(task.state));
    body = (
      <div className="flex flex-col gap-6">
        {failed && <Banner tone="critical" size="compact" title="Tasks couldn't be loaded." body="These may be out of date." action={<Button variant="secondary" size="sm" onClick={reload}>Try again</Button>} />}
        {block && (
          <TaskBlockHostProvider value={host}>
            {/* This chat's task that has waited longest. It is the screen's one needs-you while it shows. */}
            <TaskNeedsYouBlock task={block} more={rows.waiting.length} />
          </TaskBlockHostProvider>
        )}
        {waitingRows.length > 0 && (
          <section aria-label="Waiting on you" className="flex flex-col gap-2">
            <SectionHeader title="Waiting on you" count={waitingRows.length} level={3} />
            <Rows label="Waiting on you">
              {waitingRows.map((task) => (
                <WaitingRow key={task.id} task={task} />
              ))}
            </Rows>
          </section>
        )}
        {empty ? (
          <EmptyState
            overline="Tasks · 0"
            title="No tasks in this chat."
            body="Coding work, in a sandbox. You check the plan, then review the changes."
            action={
              <Button variant="secondary" onClick={newTask}>
                New task
              </Button>
            }
          />
        ) : (
          <section aria-label="This chat" className="flex flex-col gap-2">
            <SectionHeader title="This chat" count={open.length} level={3} action={startButton} />
            {open.length > 0 && (
              <Rows label="This chat">
                {open.map((task) => (
                  <TaskRow key={task.id} task={task} href={taskPath(task.id)} />
                ))}
              </Rows>
            )}
          </section>
        )}
        {ended.length > 0 && (
          // Ended tasks fold away, like resolved threads (Sean, 2026-11-25).
          <section aria-label="Ended" className="flex flex-col gap-2">
            <SectionHeader collapsible title="Ended" count={ended.length} open={endedOpen} onOpenChange={setEndedOpen} level={3}>
              <Rows label="Ended">
                {ended.map((task) => (
                  <TaskRow key={task.id} task={task} href={taskPath(task.id)} />
                ))}
              </Rows>
            </SectionHeader>
          </section>
        )}
        {rows.elsewhere.length > 0 && (
          <section aria-label="Elsewhere" className="flex flex-col gap-2">
            <SectionHeader title="Elsewhere" count={rows.elsewhere.length} level={3} />
            <Rows label="Elsewhere" beside={false}>
              {rows.elsewhere.map((task) => (
                <TaskRow key={task.id} task={task} href={taskPath(task.id)} />
              ))}
            </Rows>
          </section>
        )}
      </div>
    );
  }

  return (
    <div data-tab="tasks" className="flex flex-col gap-6">
      {!available && <Banner tone="info" size="compact" title="Tasks can't run on this server yet." />}
      {body}
      {/* The same form the top bar opens, started on this chat. */}
      {formUsed && (
        <Suspense fallback={null}>
          <NewTaskLayer open={adding} onOpenChange={setAdding} sessionId={sessionId} />
        </Suspense>
      )}
    </div>
  );
}
