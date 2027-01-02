import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { BranchMark, EmptyState, Icon, ListRow, SectionHeader, TaskRow, type StatusOrbState } from "@unicron/ui";
import { type MadeItem, type Session, type TaskView } from "@warpcore/contracts";
import type { WorkPull } from "@warpcore/contracts/pulls";
import { useConversation } from "../chat/conversation-state";
import { sessionPath, taskPath, type Route } from "../chat/route";
import { useThreadHref } from "../chat/thread-href";
import { UNTITLED_CHAT } from "../chat/title";
import { readPulls } from "../chat/pulls-api";
import { EVERY_THREAD, findThreads, FindThreads, isFinding } from "./find-threads";
import { useMade, MadeHere, MadeInThread, madeByThread } from "./made-here";
import { pullWords } from "../shell/place-status";
import { useKeptPlace } from "../shell/kept-place";
import { useProjects } from "../shell/projects";
import { When } from "../shell/when";
import { GamingMark } from "../tasks/gaming-mark";
import { recapLine, taskStatusWord } from "../tasks/task-row";
import { orbStateOf } from "../tasks/task-status";
import { groupWork } from "../tasks/work-groups";
import { TASKS_CHANGED, useAllTasks, usePolling } from "../tasks/tasks-state";

export type Group = { key: "needs-you" | "working" | "coming" | "talk" | "done"; title: string; tasks?: TaskView[]; chats?: Session[] };

const chatNeedsYou = (chat: Session) => Boolean(chat.needsYou || chat.asking || chat.question);

/**
 * A project's threads, in the groups Home and the Board use (Warpcore navigation canvas, call 5), with
 * Talk only (its conversations with no task, unless one needs the person) before Done. Empty groups are left out. The project's own
 * chat is never a thread: it stands above them all.
 */
export function threadGroups(tasks: readonly TaskView[], chats: readonly Session[]): Group[] {
  const grouped = groupWork(tasks);
  // A conversation with a task in it is that task's thread; the rest are talk.
  const withTasks = new Set(tasks.map((t) => t.sessionId));
  const talk = chats.filter((c) => !withTasks.has(c.id));
  const groups: Group[] = [
    { key: "needs-you", title: "Needs you", tasks: grouped.needs, chats: talk.filter(chatNeedsYou) },
    { key: "working", title: "Working", tasks: grouped.working },
    { key: "coming", title: "Coming up", tasks: grouped.coming },
    { key: "talk", title: "Talk only", chats: talk.filter((c) => !chatNeedsYou(c)) },
    { key: "done", title: "Done", tasks: grouped.done },
  ];
  return groups.filter((g) => (g.tasks?.length ?? 0) + (g.chats?.length ?? 0) > 0);
}

/** Where a task's thread opens: its conversation, beside the project's chat where there's room (`useThreadHref`), or the task alone when it has none. */
export const threadHref = (task: Pick<TaskView, "id" | "sessionId">, chatHref: (id: string) => string = sessionPath) => (task.sessionId ? chatHref(task.sessionId) : taskPath(task.id));

const FOLDED_KEY = "warpcore.threadsFolded";
type Part = Group["key"] | "made";

/** Which parts are folded, remembered on this device. Done starts folded. */
function useFolded(): [ReadonlySet<Part>, (part: Part, open: boolean) => void] {
  const [folded, setFolded] = useState<ReadonlySet<Part>>(() => {
    try {
      const kept = localStorage.getItem(FOLDED_KEY);
      if (kept !== null) return new Set(kept.split(",") as Part[]);
    } catch {
      // Not remembered: as it starts.
    }
    return new Set<Part>(["done"]);
  });
  const set = (part: Part, open: boolean) => {
    const next = new Set(folded);
    if (open) next.delete(part);
    else next.add(part);
    setFolded(next);
    try {
      localStorage.setItem(FOLDED_KEY, [...next].join(","));
    } catch {
      // Lasts as long as the page does.
    }
  };
  return [folded, set];
}

/** The pull requests each task opened. One that can't be read keeps the last answer. */
function usePulls(): ReadonlyMap<string, WorkPull[]> {
  const [pulls, setPulls] = useState<WorkPull[]>([]);
  const read = useCallback(() => void readPulls().then(setPulls, () => undefined), []);
  usePolling(read, 60_000);
  useEffect(() => {
    window.addEventListener(TASKS_CHANGED, read);
    return () => window.removeEventListener(TASKS_CHANGED, read);
  }, [read]);
  return useMemo(() => {
    const byTask = new Map<string, WorkPull[]>();
    for (const pull of pulls) byTask.set(pull.taskId, [...(byTask.get(pull.taskId) ?? []), pull]);
    return byTask;
  }, [pulls]);
}

const chatOrb = (chat: Session): StatusOrbState =>
  chatNeedsYou(chat) ? "needs-you" : chat.replyState === "running" ? "working" : chat.replyState === "failed" ? "failed" : "idle";

/**
 * A stand-in for a Unicron gap: TaskRow names itself by its mark and title alone, while it also shows its
 * time and line, so its name doesn't match what's read on screen. Without the two it's named by all it shows.
 */
const NAMED_BY_ALL = { "aria-labelledby": undefined, "aria-describedby": undefined };

/** A thread: its row, then its pull requests and what it made, joined to its mark by a line. */
function Thread({ title, row, pulls = [], made = [], ...data }: { title: string; row: ReactNode; pulls?: readonly WorkPull[]; made?: readonly MadeItem[]; "data-task"?: string; "data-state"?: string }) {
  const under = pulls.length + made.length > 0;
  return (
    <div role="listitem" className="thread" {...data}>
      <div className="relative">
        {row}
        {under && <span aria-hidden="true" className="thread-stem" />}
      </div>
      {pulls.length > 0 && (
        <div className="thread-branch">
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {pulls.map((pull) => (
              <a key={pull.url} href={pull.url} target="_blank" rel="noreferrer" className="hit-area relative inline-flex min-h-6 items-center gap-1.5 rounded-sm type-ui text-text-body hover:underline">
                <BranchMark state={pull.state} size="sm" label={null} />
                <span className="sr-only">{pullWords(pull)}</span>
                <span aria-hidden="true">#{pull.number}</span>
              </a>
            ))}
          </div>
        </div>
      )}
      {made.length > 0 && (
        <div className="thread-branch">
          <MadeInThread items={made} thread={title} />
        </div>
      )}
    </div>
  );
}

/**
 * The project page's threads column, beside the open thread (Warpcore canvas, Project): the project's
 * name, its chat first ("Plans the work and starts threads"), what it made, then the threads by
 * attention, each part folding (Claude's project panel, Sean 2026-12-30). The row of what's open is marked current. `headless`: under a page head
 * that names the project (the phone's project page), with no chat row, since its Chat tab is that.
 * `inPanel`: the Threads tab of the project chat's panel (TH.5), under the tab that names it, so
 * neither the name nor the chat row, since that chat is the one open.
 */
export function ProjectThreads({ projectId, route, headless = false, inPanel = false }: { projectId: string; route: Route; headless?: boolean; inPanel?: boolean }) {
  const { sessions, unread } = useConversation();
  const { tasks } = useAllTasks();
  const projects = useProjects(sessions);
  const chatHref = useThreadHref();
  const [folded, fold] = useFolded();
  const pulls = usePulls();

  const name = projects.find((p) => p.id === projectId)?.name ?? "Project";
  const own = useMemo(() => sessions.filter((s) => s.projectId === projectId && !s.archivedAt), [sessions, projectId]);
  const chat = own.find((s) => s.kind === "project_chat");
  const chats = own.filter((s) => s.kind !== "project_chat");
  const projectTasks = useMemo(() => (tasks ?? []).filter((t) => t.projectId === projectId), [tasks, projectId]);
  const made = useMade(projectId, own);
  const { byTask, byChat } = useMemo(() => madeByThread(made, projectTasks), [made, projectTasks]);
  const all = threadGroups(projectTasks, chats);
  const [find, setFind] = useState(EVERY_THREAD);
  // A group that emptied since it was picked no longer holds the list to nothing.
  const asked = all.some((it) => it.key === find.show) ? find : { ...find, show: "all" as const };
  const finding = inPanel && isFinding(asked);
  const groups = finding ? findThreads(all, asked, { byTask, byChat }) : all;

  const place = useKeptPlace();

  const openId = route.kind === "session" ? (route.thread ?? route.id) : null;
  const besideTask = route.kind === "session" && route.beside?.kind === "task" ? route.beside.id : null;

  return (
    <section aria-label={`${name} threads`} data-slot="project-threads" ref={place.ref} onClickCapture={place.onClickCapture} className="flex h-full min-h-0 flex-col">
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
      {inPanel && all.length > 0 && <FindThreads find={asked} groups={all} onChange={setFind} />}
      <div className={`flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-6 fade-y px-3 ${headless || inPanel ? "-mx-3" : ""}`}>
        {!finding && <MadeHere key={projectId} projectId={projectId} items={made} open={!folded.has("made")} onOpenChange={(open) => fold("made", open)} />}
        {finding && groups.length === 0 && <EmptyState size="sm" icon="search" title="Nothing matches" actionLabel={asked.show === "all" ? undefined : "Show everything"} onAction={() => setFind({ ...asked, show: "all" })} />}
        {all.length === 0 && <EmptyState size="sm" icon="chat" title="Nothing open" />}
        {groups.map((group) => {
          const count = (group.tasks?.length ?? 0) + (group.chats?.length ?? 0);
          const list = (
            <div role="list" aria-label={group.title} className="-mx-3">
              {group.tasks?.map((task) => {
                const done = group.key === "done";
                const recap = done ? undefined : recapLine(task.work?.recap.needsYou ?? task.work?.recap.happened, taskStatusWord(task));
                return (
                  <Thread
                    key={task.id}
                    data-task={task.id}
                    data-state={task.state}
                    title={task.title}
                    pulls={done ? undefined : pulls.get(task.id)}
                    made={byTask.get(task.id)}
                    row={
                      <TaskRow
                        {...NAMED_BY_ALL}
                        href={threadHref(task, chatHref)}
                        state={orbStateOf(task.state, task.stopping)}
                        title={done ? <span className="text-text-secondary">{task.title}</span> : task.title}
                        time={<When at={task.updatedAt} />}
                        line={recap && <span className="line-clamp-2 whitespace-normal">{recap}</span>}
                        helpers={task.gaming ? <GamingMark task={task} /> : undefined}
                        unread={task.work?.unread}
                        selected={besideTask === task.id}
                      />
                    }
                  />
                );
              })}
              {group.chats?.map((chat) => {
                const title = chat.title?.trim() || UNTITLED_CHAT;
                return (
                  <Thread
                    key={chat.id}
                    title={title}
                    made={byChat.get(chat.id)}
                    row={<TaskRow {...NAMED_BY_ALL} href={chatHref(chat.id)} state={chatOrb(chat)} title={title} time={<When at={chat.updatedAt} />} unread={unread.has(chat.id)} selected={openId === chat.id && !besideTask} />}
                  />
                );
              })}
            </div>
          );
          return (
            <div key={group.key} data-thread-group={group.key}>
              {finding ? (
                // What was found shows, in Done too, whatever is folded.
                <>
                  <SectionHeader title={group.title} count={count} level={3} />
                  {list}
                </>
              ) : (
                <SectionHeader title={group.title} count={count} level={3} collapsible open={!folded.has(group.key)} onOpenChange={(open) => fold(group.key, open)}>
                  {list}
                </SectionHeader>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
