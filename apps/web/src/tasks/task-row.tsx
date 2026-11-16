import type { ReactNode } from "react";
import { ListRow } from "@unicron/ui";
import { isTaskActive, type TaskView } from "@warpcore/contracts";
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
 * One task, in any list of tasks: its title, then `<chat title> // Coding // 3h`, and its state's
 * word. No number in front: the server gives a task none, and a position would read as one. A
 * running task is in the live ink, with a bar of its plan's steps. The row is a link to the task.
 * `menu` (optional, A3) is the row's overflow menu: `DropdownMenuItem`s, shown as Unicron's overflow
 * button on hover and focus (always on touch), and on the Menu key, Shift+F10 and a right click.
 */
export function TaskRow({ task, selected = false, href, menu }: { task: TaskView; selected?: boolean; href: string; menu?: ReactNode }) {
  const running = isTaskActive(task.state) && task.state !== "queued" && !task.stopping;
  const steps = running ? task.progress : null;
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
      meta={metaLine(task.sessionTitle ?? UNTITLED, aliasLabel(task.alias), <When at={task.updatedAt} />)}
      status={taskStatusWord(task)}
      tone={running ? "live" : "neutral"}
      marks={task.gaming ? <GamingMark task={task} /> : undefined}
      menu={menu}
      // A cell per step of the plan, as many filled as are done.
      progress={steps ? { value: Math.max(0, steps.step - 1), min: 0, max: steps.of, segments: Math.min(steps.of, 32) } : undefined}
    />
  );
}
