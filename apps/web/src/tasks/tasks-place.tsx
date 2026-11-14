import { useCallback, useState } from "react";
import { Button, Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle, Icon, ToggleGroup, ToggleGroupItem, useAppFrame } from "@unicron/ui";
import { isTaskActive, isTaskEnded, type TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { taskPath } from "../chat/route";
import { useOpenCreate } from "../shell/create";
import { TaskRow } from "./task-row";
import { usePolling } from "./tasks-state";

type Show = "all" | "needs_you" | "running" | "ended";
const SHOWS: Record<Show, (task: TaskView) => boolean> = {
  all: () => true,
  needs_you: (task) => task.state === "needs_you",
  running: (task) => isTaskActive(task.state) || task.state === "planned",
  ended: (task) => isTaskEnded(task.state),
};

/**
 * Every conversation's tasks in one place (w4-08). Opening one goes to its own address,
 * `/tasks/<id>`, and the one that's open is marked.
 */
export function TasksPlace({ openId = null }: { openId?: string | null }) {
  const [tasks, setTasks] = useState<TaskView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [show, setShow] = useState<Show>("all");
  const openCreate = useOpenCreate();
  const { layout } = useAppFrame();
  const phone = layout === "phone" || layout === "rail";

  const load = useCallback(() => {
    api.tasks().then(
      (r) => {
        setTasks(r.tasks);
        setFailed(false);
      },
      () => setFailed(true),
    );
  }, []);
  const live = tasks?.some((task) => isTaskActive(task.state)) ?? false;
  usePolling(load, live ? 2_500 : 15_000);

  const shown = (tasks ?? []).filter(SHOWS[show]).sort((a, b) => Number(b.state === "needs_you") - Number(a.state === "needs_you"));

  return (
    <section aria-label="Tasks" className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-surface-slot">
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-3 p-3">
        <div className="flex shrink-0 items-center justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight">Tasks</h2>
          {/* A phone has no top bar, and its own create button comes with the phone chrome. Until then the form opens from here, unless the empty list below already offers it. */}
          {phone && tasks?.length !== 0 && (
            <Button variant="outline" size="sm" onClick={() => openCreate("task")}>
              <Icon name="add" data-icon="inline-start" />
              New task
            </Button>
          )}
        </div>
        <div className="shrink-0 overflow-x-auto">
          <ToggleGroup
            aria-label="Show"
            value={[show]}
            onValueChange={(next: unknown[]) => {
              if (typeof next[0] === "string" && next[0] in SHOWS) setShow(next[0] as Show);
            }}
          >
            <ToggleGroupItem value="all">All</ToggleGroupItem>
            <ToggleGroupItem value="needs_you">Needs you</ToggleGroupItem>
            <ToggleGroupItem value="running">Running</ToggleGroupItem>
            <ToggleGroupItem value="ended">Ended</ToggleGroupItem>
          </ToggleGroup>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {failed && tasks === null ? (
            <p role="alert" className="py-4 text-center text-sm text-destructive">
              Tasks couldn't be loaded. Check your connection and try again.
            </p>
          ) : tasks === null ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Loading.</p>
          ) : shown.length > 0 ? (
            <div role="list" aria-label="Tasks">
              {shown.map((task) => (
                <TaskRow key={task.id} task={task} selected={task.id === openId} href={taskPath(task.id)} />
              ))}
            </div>
          ) : show !== "all" ? (
            <p className="py-4 text-center text-sm text-muted-foreground">None.</p>
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Icon name="task" />
                </EmptyMedia>
                <EmptyTitle>No tasks yet</EmptyTitle>
                <EmptyDescription>Give an agent coding work. You check the plan, then review the changes.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="secondary" onClick={() => openCreate("task")}>
                  New task
                </Button>
              </EmptyContent>
            </Empty>
          )}
        </div>
      </div>
    </section>
  );
}
