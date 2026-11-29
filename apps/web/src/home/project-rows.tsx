import { useMemo } from "react";
import { IconTile, ListRow, useAppFrame } from "@unicron/ui";
import { isTaskActive, type Project, type TaskView } from "@warpcore/contracts";
import { useConversation } from "../chat/conversation-state";
import { projectPath } from "../chat/route";
import { meta } from "../shell/format";
import { lastActive, projectHref, projectMark } from "../shell/projects";
import { useLongPress } from "../shell/long-press";
import { When } from "../shell/when";
import { RowChevron, RowGroup } from "../shell/row-group";
import { useAllTasks, useNeedsYou } from "../tasks/tasks-state";

/** A project's state in a few words: `1 waiting · 2 running`, or `Quiet`. */
export function projectState(waiting: number, running: number): string {
  return meta(waiting > 0 && `${waiting} waiting`, running > 0 && `${running} running`) || "Quiet";
}

/** How many of a project's tasks wait on the person, and how many run, by project id. */
export function tasksByProject(waiting: readonly TaskView[], all: readonly TaskView[] | null) {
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
 * Projects as rows, most active first (as `projects` comes): each with what waits and runs in it,
 * the needs-you mark when something waits, and when it last moved. Home shows the first few; the
 * phone's Projects screen shows them all.
 */
export function ProjectRows({ projects, label = "Projects", onLongPress }: { projects: readonly Project[]; label?: string; onLongPress?: (project: Project) => void }) {
  const { sessions } = useConversation();
  const { tasks: waiting } = useNeedsYou();
  const { tasks: all } = useAllTasks();
  const byProject = useMemo(() => tasksByProject(waiting, all), [all, waiting]);
  const active = useMemo(() => lastActive(sessions), [sessions]);
  // A phone opens a project on its own page, with its tabs (Warpcore canvas, Phone); wider, on its chat beside its threads.
  const { phone } = useAppFrame();
  const rows = (
    <>
      {projects.map((project) => {
        const counts = byProject.get(project.id) ?? { waiting: 0, running: 0 };
        const at = active.get(project.id) ?? project.updatedAt;
        return (
          <PressRow key={project.id} onLongPress={onLongPress && (() => onLongPress(project))}>
          <ListRow
            role="listitem"
            data-project={project.id}
            metaStyle="plain"
            href={phone ? projectPath(project.id) : projectHref(project, sessions)}
            // The same coloured mark as the sidebar (QA): one project, one look, on every screen.
            leading={<IconTile {...projectMark(project)} size="s" />}
            title={project.name}
            // A phone says what's happening, or when it last moved, on one line, and ends in a chevron (page review, Projects).
            meta={phone && counts.waiting + counts.running === 0 ? <When at={at} prefix="Updated" /> : projectState(counts.waiting, counts.running)}
            statusMark={counts.waiting > 0 ? { icon: "warning--alt", label: "Needs you", tone: "needs-you" } : undefined}
            status={phone ? undefined : <When at={at} />}
            action={phone ? <RowChevron /> : undefined}
          />
          </PressRow>
        );
      })}
    </>
  );
  // A phone's projects sit in one rounded group under Recent (page review, Projects on a phone).
  return phone ? (
    <RowGroup label={label} title="Recent">
      {rows}
    </RowGroup>
  ) : (
    <div role="list" aria-label={label}>
      {rows}
    </div>
  );
}

/** A row's long press (decision 3; audit G9): its menu as a sheet on a touch screen. Without one, the row as it is. */
function PressRow({ onLongPress, children }: { onLongPress?: () => void; children: React.ReactNode }) {
  const press = useLongPress(onLongPress);
  return onLongPress ? <div {...press}>{children}</div> : <>{children}</>;
}
