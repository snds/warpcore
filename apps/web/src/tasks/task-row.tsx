import type { ReactNode } from "react";
import { Badge, Icon, ListRow, type IconName } from "@unicron/ui";
import { isTaskActive, STATE_LOOK, type TaskView } from "@warpcore/contracts";
import { aliasLabel } from "../chat/auto-alias";
import { UNTITLED } from "../chat/title";
import { runClock } from "../shell/format";
import { metaLine, When } from "../shell/when";
import { GamingMark } from "./gaming-mark";
import { ORB_COPY } from "./task-status";

/** The state's word. A task that's running says so with how long it has run: `+ Running 04:12`. One that hasn't started yet is `Queued` (M06). */
export function taskStatusWord(task: Pick<TaskView, "state" | "stopping" | "elapsedMs">): string {
  if (task.stopping) return "Stopping";
  if (task.state === "queued") return "Queued";
  if (isTaskActive(task.state)) return task.elapsedMs !== null ? `+ Running ${runClock(task.elapsedMs)}` : "+ Running";
  return ORB_COPY[task.state];
}

/**
 * One task, in any list of tasks: its title, then `<project> · <chat title> · Coding · 3h` (the Board
 * and Home name the project; a list inside one project leaves it out), and its state's
 * word. No number in front: the server gives a task none, and a position would read as one. A
 * running task is in the live ink, with a bar of its plan's steps. The row is a link to the task.
 * `menu` (optional, A3) is the row's overflow menu: `DropdownMenuItem`s, shown as Unicron's overflow
 * button on hover and focus (always on touch), and on the Menu key, Shift+F10 and a right click.
 */
export function TaskRow({ task, project, selected = false, href, menu, action }: { task: TaskView; project?: string; selected?: boolean; href: string; menu?: ReactNode; action?: ReactNode }) {
  const running = isTaskActive(task.state) && task.state !== "queued" && !task.stopping;
  const steps = running ? task.progress : null;
  // T1.5: with the server's state set, the row leads with the state's icon (its own shape, so colour is never the
  // only signal), carries the one thing it needs on its own line, and an unread dot kept apart from the state.
  const work = task.work;
  const look = work ? STATE_LOOK[work.state] : null;
  return (
    <ListRow
      role="listitem"
      data-task={task.id}
      data-state={task.state}
      data-open={selected ? "" : undefined}
      metaStyle="plain"
      selected={selected}
      href={href}
      title={task.title}
      meta={metaLine(project, task.sessionTitle ?? UNTITLED, aliasLabel(task.alias), <When at={task.updatedAt} />)}
      status={taskStatusWord(task)}
      tone={running ? "live" : "neutral"}
      data-work={work?.state}
      leading={look ? <Icon name={look.icon as IconName} label={look.label} tone={look.tone === "danger" ? "destructive" : look.tone === "neutral" || look.tone === "muted" ? "muted" : undefined} /> : undefined}
      detail={recapLine(work?.recap.needsYou ?? work?.recap.happened, taskStatusWord(task))}
      // Unicron's unread square belongs to message rows; an inline row says it with a badge, apart from the state. A
      // Badge, so it sits in the badge's small mono type and never outweighs the title (it was bare body text).
      badge={work?.unread ? <Badge tone="neutral">New</Badge> : undefined}
      marks={task.gaming ? <GamingMark task={task} /> : undefined}
      menu={menu}
      action={action}
      // A cell per step of the plan, as many filled as are done.
      progress={steps ? { value: Math.max(0, steps.step - 1), min: 0, max: steps.of, segments: Math.min(steps.of, 32) } : undefined}
    />
  );
}

/** The row's line under its meta, unless it only says the state again ("Stopped." under "Stopped"). */
export function recapLine(recap: string | null | undefined, status: string): string | undefined {
  if (!recap) return undefined;
  const bare = (text: string) => text.replace(/^\+\s*/, "").replace(/[.\s]+$/, "").toLowerCase();
  return bare(recap) === bare(status) ? undefined : recap;
}
