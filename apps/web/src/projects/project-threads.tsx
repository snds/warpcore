import { useMemo, useState } from "react";
import { EmptyState, FilterChip, FilterChipGroup, Icon, ListRow, SectionHeader } from "@unicron/ui";
import { isTaskEnded, type MadeItem, type Session, type TaskView } from "@warpcore/contracts";
import { useConversation } from "../chat/conversation-state";
import { sessionPath, taskPath, type Route } from "../chat/route";
import { UNTITLED_CHAT } from "../chat/title";
import { useMade, MadeHere, MadeLink, madeByThread } from "./made-here";
import { useProjects } from "../shell/projects";
import { When } from "../shell/when";
import { TaskRow } from "../tasks/task-row";
import { orderTasks } from "../tasks/tasks-place";
import { useAllTasks } from "../tasks/tasks-state";

export type ThreadsShow = "open" | "done" | "all";

const SHOWS: { value: ThreadsShow; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "done", label: "Done" },
  { value: "all", label: "All" },
];

type Group = { key: "needs-you" | "working" | "talk" | "done"; title: string; tasks?: TaskView[]; chats?: Session[] };

/**
 * A project's threads, by attention (Warpcore canvas, Project and Threads A): Needs you, Working,
 * Talk only (its conversations with no task), then Done. Open leaves Done out; Done is only that.
 * Empty groups are left out. The project's own chat is never a thread: it stands above them all.
 */
export function threadGroups(tasks: readonly TaskView[], chats: readonly Session[], show: ThreadsShow): Group[] {
  const ordered = orderTasks([...tasks]);
  const groups: Group[] = [];
  if (show !== "done") {
    groups.push({ key: "needs-you", title: "Needs you", tasks: ordered.filter((t) => t.state === "needs_you") });
    groups.push({ key: "working", title: "Working", tasks: ordered.filter((t) => t.state !== "needs_you" && !isTaskEnded(t.state)) });
    // A conversation with a task in it is that task's thread; the rest are talk.
    const withTasks = new Set(tasks.map((t) => t.sessionId));
    groups.push({ key: "talk", title: "Talk only", chats: chats.filter((c) => !withTasks.has(c.id)) });
  }
  if (show !== "open") groups.push({ key: "done", title: "Done", tasks: ordered.filter((t) => isTaskEnded(t.state)) });
  return groups.filter((g) => (g.tasks?.length ?? 0) + (g.chats?.length ?? 0) > 0);
}

/** Where a task's thread opens: its conversation, with the task beside it, or the task alone when it has none. */
export const threadHref = (task: Pick<TaskView, "id" | "sessionId">) => (task.sessionId ? sessionPath(task.sessionId, { kind: "task", id: task.id }) : taskPath(task.id));

const pictureOf = (item: MadeItem | undefined) => (item ? <MadeLink item={item} size="row" /> : undefined);

/**
 * The project page's threads column, beside the open thread (Warpcore canvas, Project): the project's
 * name, its chat first ("Plans the work and starts threads"), the Open, Done and All chips, then the
 * threads by attention. The row of what's open is marked current. `headless`: under a page head
 * that names the project (the phone's project page), with no chat row, since its Chat tab is that.
 * `inPanel`: the Threads tab of the project chat's panel (TH.5), under the tab that names it, so
 * neither the name nor the chat row, since that chat is the one open.
 */
export function ProjectThreads({ projectId, route, headless = false, inPanel = false }: { projectId: string; route: Route; headless?: boolean; inPanel?: boolean }) {
  const { sessions } = useConversation();
  const { tasks } = useAllTasks();
  const projects = useProjects(sessions);
  const [show, setShow] = useState<ThreadsShow>("open");

  const name = projects.find((p) => p.id === projectId)?.name ?? "Project";
  const own = useMemo(() => sessions.filter((s) => s.projectId === projectId && !s.archivedAt), [sessions, projectId]);
  const chat = own.find((s) => s.kind === "project_chat");
  const chats = own.filter((s) => s.kind !== "project_chat");
  const projectTasks = useMemo(() => (tasks ?? []).filter((t) => t.projectId === projectId), [tasks, projectId]);
  const made = useMade(projectId, own);
  const { byTask, byChat } = useMemo(() => madeByThread(made, projectTasks), [made, projectTasks]);
  const groups = threadGroups(projectTasks, chats, show);

  const openId = route.kind === "session" ? route.id : null;
  const besideTask = route.kind === "session" && route.beside?.kind === "task" ? route.beside.id : null;

  return (
    <section aria-label={`${name} threads`} data-slot="project-threads" className="flex h-full min-h-0 flex-col">
      {!headless && !inPanel && <h2 className="px-3 pt-3 type-section-title text-text-body">{name}</h2>}
      {/* The project's chat runs edge to edge, as the threads under it do. On a phone the project's Chat tab is the way to it. */}
      <div className={headless || inPanel ? undefined : "pt-2"}>
        {chat && !headless && !inPanel && (
          <div role="list" aria-label="Project chat">
            <ListRow
              role="listitem"
              metaStyle="plain"
              href={sessionPath(chat.id)}
              selected={openId === chat.id && !besideTask}
              leading={<Icon name="chat" />}
              title="Project chat"
              meta="Plans the work and starts threads"
            />
          </div>
        )}
      </div>
      {/* One scroller for all of it, so See all can run as long as it needs. */}
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pb-6 pointer-fine:fade-y">
        <MadeHere items={made} />
        <div className={`flex flex-col gap-3 pt-2 pb-2 ${headless || inPanel ? "" : "px-3"}`}>
          <FilterChipGroup overflow label="Show threads" value={show} onValueChange={(next) => setShow(next as ThreadsShow)}>
            {SHOWS.map(({ value, label }) => (
              <FilterChip key={value} value={value}>
                {label}
              </FilterChip>
            ))}
          </FilterChipGroup>
        </div>
        {groups.length === 0 && <EmptyState size="sm" icon="chat" title={show === "done" ? "Nothing done yet" : "Nothing open"} />}
        {groups.map((group) => (
          <div key={group.key} data-thread-group={group.key}>
            <SectionHeader title={group.title} level={3} />
            <div role="list" aria-label={group.title}>
              {group.tasks?.map((task) => <TaskRow key={task.id} task={task} selected={besideTask === task.id} href={threadHref(task)} action={pictureOf(byTask.get(task.id))} />)}
              {group.chats?.map((s) => (
                <ListRow
                  key={s.id}
                  role="listitem"
                  size="compact"
                  metaStyle="plain"
                  href={sessionPath(s.id)}
                  selected={openId === s.id && !besideTask}
                  leading={<Icon name="chat" />}
                  title={s.title?.trim() || UNTITLED_CHAT}
                  status={<When at={s.updatedAt} />}
                  action={pictureOf(byChat.get(s.id))}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
