import { useCallback, useState } from "react";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle, Icon, Item, ItemContent, ItemDescription, ItemGroup, ItemMain, ItemMedia, ItemTitle, ToggleGroup, ToggleGroupItem } from "@unicron/ui";
import { isTaskActive, isTaskEnded, type TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { ago } from "../chat/list-row";
import { UNTITLED } from "../chat/title";
import { orbLabel, StatusOrb } from "../ext/status-orb";
import { useConversationPanel } from "../shell/list-panel";
import { GamingMark } from "./gaming-mark";
import { usePolling } from "./tasks-state";

type Show = "all" | "needs_you" | "running" | "ended";
const SHOWS: Record<Show, (task: TaskView) => boolean> = {
  all: () => true,
  needs_you: (task) => task.state === "needs_you",
  running: (task) => isTaskActive(task.state) || task.state === "planned",
  ended: (task) => isTaskEnded(task.state),
};

/**
 * Every conversation's tasks in one place (w4-08). It owns nothing: opening one goes to its
 * conversation, with the task open in the panel.
 */
export function TasksPlace() {
  const { showTask } = useConversationPanel();
  const [tasks, setTasks] = useState<TaskView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [show, setShow] = useState<Show>("all");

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
        <h2 className="shrink-0 text-lg font-semibold tracking-tight">Tasks</h2>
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
            <ItemGroup aria-label="Tasks">
              {shown.map((task) => (
                <div role="listitem" key={task.id} data-task={task.id} data-state={task.state}>
                  <Item size="xs">
                    <ItemMain onClick={() => showTask(task.sessionId, task.id)}>
                      <ItemMedia>
                        <StatusOrb state={task.state} progress={task.progress} stopping={task.stopping} />
                      </ItemMedia>
                      <div className="min-w-0 flex-1">
                        <ItemContent>
                          <ItemTitle>
                            <span className="line-clamp-1 wrap-anywhere">{task.title}</span>
                            <GamingMark task={task} />
                          </ItemTitle>
                          <ItemDescription>
                            {orbLabel(task.state, task.progress, task.stopping)} · {task.sessionTitle ?? UNTITLED} · {ago(task.updatedAt)}
                          </ItemDescription>
                        </ItemContent>
                      </div>
                    </ItemMain>
                  </Item>
                </div>
              ))}
            </ItemGroup>
          ) : show !== "all" ? (
            <p className="py-4 text-center text-sm text-muted-foreground">None.</p>
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Icon name="task_alt" />
                </EmptyMedia>
                <EmptyTitle>No tasks yet</EmptyTitle>
                <EmptyDescription>Start one from a conversation's panel.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </div>
      </div>
    </section>
  );
}
