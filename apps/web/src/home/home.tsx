import { lazy, Suspense, useMemo, type ReactNode } from "react";
import { Button, Icon, ListRow, SectionHeader } from "@unicron/ui";
import { isTaskActive, type Session, type TaskView } from "@warpcore/contracts";
import { useConversation } from "../chat/conversation-state";
import { CHATS_PATH, sessionPath, taskPath } from "../chat/route";
import { UNTITLED_CHAT } from "../chat/title";
import { counted, meta } from "../shell/format";
import { lastActive, nameFrom, projectHref, useProjects } from "../shell/projects";
import { useViewer } from "../shell/status";
import { When } from "../shell/when";
import { TaskRow } from "../tasks/task-row";
import { useAllTasks, useNeedsYou } from "../tasks/tasks-state";

/** The Ask Row loads apart from the first screen, so a question costs nothing until one waits. */
const TaskAsk = lazy(() => import("../tasks/task-ask").then((m) => ({ default: m.TaskAsk })));

/** How many projects and conversations Home lists; the sidebar and All conversations have the rest. */
const PROJECTS_SHOWN = 5;
const RECENT_SHOWN = 5;

/** "Good morning", "Good afternoon" or "Good evening", by the device's clock. */
export function greeting(now = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** The line under the greeting: what needs the person, and what runs. Nothing of either: one short line. */
export function summaryLine(waiting: number, running: number): string {
  const parts = [
    waiting > 0 ? `${counted(waiting, "thing")} ${waiting === 1 ? "needs" : "need"} you.` : null,
    running > 0 ? `${counted(running, "task")} ${running === 1 ? "is" : "are"} running.` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" ") : "Nothing needs you.";
}

/** A project's state in a few words: `1 waiting · 2 running`, or `Quiet`. */
export function projectState(waiting: number, running: number): string {
  return meta(waiting > 0 && `${waiting} waiting`, running > 0 && `${running} running`) || "Quiet";
}

/** How many of a project's tasks wait on the person, and how many run, by project id. */
function tasksByProject(waiting: readonly TaskView[], all: readonly TaskView[] | null) {
  const by = new Map<string, { waiting: number; running: number }>();
  const add = (id: string | null | undefined, key: "waiting" | "running") => {
    if (!id) return;
    const now = by.get(id) ?? { waiting: 0, running: 0 };
    now[key] += 1;
    by.set(id, now);
  };
  for (const task of waiting) add(task.projectId, "waiting");
  for (const task of all ?? []) if (isTaskActive(task.state) && !task.stopping) add(task.projectId, "running");
  return by;
}

/**
 * Home (Warpcore canvas 5): where the app opens. A greeting with what needs the person and what
 * runs, the box to start something, then what waits on them, their projects most active first, and
 * the newest conversations. `composer` is the new chat's own box: sending from it starts a chat.
 */
export function Home({ composer }: { composer: ReactNode }) {
  const { sessions } = useConversation();
  const viewer = useViewer();
  const { tasks: waiting } = useNeedsYou();
  const { tasks: all } = useAllTasks();
  const projects = useProjects(sessions);

  const running = (all ?? []).filter((task) => isTaskActive(task.state) && !task.stopping).length;
  const byProject = useMemo(() => tasksByProject(waiting, all), [all, waiting]);
  const active = useMemo(() => lastActive(sessions), [sessions]);
  const recent = useMemo<Session[]>(() => sessions.filter((s) => s.kind !== "project_chat" && !s.archivedAt).slice(0, RECENT_SHOWN), [sessions]);
  const name = nameFrom(viewer);

  return (
    <div data-slot="home" className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex w-full flex-col gap-8 px-3 pt-10 pb-8">
        <div className="flex flex-col gap-1.5">
          <h1 className="type-page-title text-text-body">{viewer === undefined ? greeting() : `${greeting()}, ${name}`}</h1>
          <p className="type-body text-text-secondary">{summaryLine(waiting.length, running)}</p>
        </div>

        <div data-slot="home-composer">{composer}</div>

        {waiting.length > 0 && (
          <section aria-labelledby="home-needs-you" className="flex flex-col gap-1">
            <SectionHeader id="home-needs-you" title="Needs you" count={waiting.length} level={2} />
            <div role="list" aria-label="Needs you">
              {waiting.map((task) => {
                const project = projects.find((p) => p.id === task.projectId)?.name;
                // A question is answered right here, in one click (Ask Row); anything else opens its task.
                const row = <TaskRow key={task.id} task={task} project={project} href={taskPath(task.id)} />;
                return task.waiting?.kind === "question" ? (
                  <Suspense key={task.id} fallback={row}>
                    <TaskAsk task={task} project={project} />
                  </Suspense>
                ) : (
                  row
                );
              })}
            </div>
          </section>
        )}

        {projects.length > 0 && (
          <section aria-labelledby="home-projects" className="flex flex-col gap-1">
            <SectionHeader id="home-projects" title="Projects" level={2} />
            <div role="list" aria-label="Projects">
              {projects.slice(0, PROJECTS_SHOWN).map((project) => {
                const counts = byProject.get(project.id) ?? { waiting: 0, running: 0 };
                const at = active.get(project.id) ?? project.updatedAt;
                return (
                  <ListRow
                    key={project.id}
                    role="listitem"
                    data-project={project.id}
                    metaStyle="plain"
                    href={projectHref(project, sessions)}
                    leading={<Icon name="folder" />}
                    title={project.name}
                    meta={projectState(counts.waiting, counts.running)}
                    statusMark={counts.waiting > 0 ? { icon: "warning--alt", label: "Needs you", tone: "needs-you" } : undefined}
                    status={<When at={at} />}
                  />
                );
              })}
            </div>
          </section>
        )}

        {recent.length > 0 && (
          <section aria-labelledby="home-recent" className="flex flex-col gap-1">
            <SectionHeader
              id="home-recent"
              title="Recent conversations"
              level={2}
              action={
                <Button variant="link" size="inline" render={<a href={CHATS_PATH} />}>
                  All conversations
                </Button>
              }
            />
            <div role="list" aria-label="Recent conversations">
              {recent.map((s) => (
                <ListRow
                  key={s.id}
                  role="listitem"
                  size="compact"
                  metaStyle="plain"
                  href={sessionPath(s.id)}
                  leading={<Icon name="chat" />}
                  title={s.title?.trim() || UNTITLED_CHAT}
                  status={<When at={s.updatedAt} />}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
