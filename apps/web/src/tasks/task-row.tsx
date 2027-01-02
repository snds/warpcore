import type React from "react";
import type { ReactNode } from "react";
import { Badge, Icon, ListRow, type IconName } from "@unicron/ui";
import { isTaskActive, STATE_LOOK, type TaskView } from "@warpcore/contracts";
import { aliasLabel } from "../chat/auto-alias";
import { UNTITLED } from "../chat/title";
import { counted, meta, runMinutes } from "../shell/format";
import { metaLine, When } from "../shell/when";
import { GamingMark } from "./gaming-mark";
import { ORB_COPY } from "./task-status";

/** The state's word. A task that's running says so with how long it has run: `Running · 4 min`. One that hasn't started yet is `Queued` (M06). */
export function taskStatusWord(task: Pick<TaskView, "state" | "stopping" | "elapsedMs">): string {
  if (task.stopping) return "Stopping";
  if (task.state === "queued") return "Queued";
  // Words and minutes, never a mono clock or a "+" (visual QA, 2026-11-29: gap T5).
  if (isTaskActive(task.state)) return task.elapsedMs !== null ? meta("Running", runMinutes(task.elapsedMs)) : "Running";
  return ORB_COPY[task.state];
}

/**
 * One task, in any list of tasks: its title, then `<project> · <chat title> · Coding · 3h` (the Board
 * and Home name the project; a list inside one project leaves it out), and its state's
 * word. No number in front: the server gives a task none, and a position would read as one. A
 * running task has the live orb in front and one bar of its plan's steps. The row is a link to the task.
 * `menu` (optional, A3) is the row's overflow menu: `DropdownMenuItem`s, shown as Unicron's overflow
 * button on hover and focus (always on touch), and on the Menu key, Shift+F10 and a right click.
 */
export function TaskRow({
  task,
  project,
  selected = false,
  href,
  from,
  menu,
  action,
  onOpen,
  quiet = false,
}: {
  task: TaskView;
  project?: string;
  selected?: boolean;
  href: string;
  /** The place this row stands in, for the Back arrow of the screen it opens. */
  from?: string;
  menu?: ReactNode;
  action?: ReactNode;
  /** A plain click opens it here (Home's sheet) instead of at `href`; a new tab or window still goes to `href`. */
  onOpen?: () => void;
  /**
   * The page review's row (Home): the state's icon in front, then `<project> · running 4 min`,
   * with no status words, run clock or bar of steps (shared fixes 3 and 9: no counts or mono numbers).
   */
  quiet?: boolean;
}) {
  const running = isTaskActive(task.state) && task.state !== "queued" && !task.stopping;
  const steps = running ? task.progress : null;
  // T1.5: with the server's state set, the row leads with the state's icon (its own shape, so colour is never the
  // only signal), carries the one thing it needs on its own line, and an unread dot kept apart from the state.
  const work = task.work;
  const look = work ? STATE_LOOK[work.state] : null;
  const onClick = onOpen
    ? (event: React.MouseEvent<HTMLElement>) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        onOpen();
      }
    : undefined;
  const leading = look && <StateMark look={look} />;
  if (quiet) {
    return (
      <ListRow
        role="listitem"
        data-task={task.id}
        data-state={task.state}
        metaStyle="plain"
        href={href}
        mainRender={from ? <a data-from={from} /> : undefined}
        onClick={onClick}
        title={task.title}
        // What happened, or what it needs, when the server says it; else the state in a few words.
        meta={metaLine(project, task.state === "failed" ? happened(task) : (recapLine(work?.recap.needsYou ?? work?.recap.happened, taskStatusWord(task)) ?? quietState(task)))}
        data-work={work?.state}
        leading={leading}
        badge={work?.unread ? <Badge tone="neutral">New</Badge> : undefined}
        marks={task.gaming ? <GamingMark task={task} /> : undefined}
        menu={menu}
        action={action}
      />
    );
  }
  return (
    <ListRow
      role="listitem"
      data-task={task.id}
      data-state={task.state}
      data-open={selected ? "" : undefined}
      metaStyle="plain"
      selected={selected}
      href={href}
      onClick={onClick}
      title={task.title}
      meta={metaLine(project, task.sessionTitle ?? UNTITLED, aliasLabel(task.alias), <When at={task.updatedAt} />)}
      status={taskStatusWord(task)}
      // The live orb at its start says it runs; the words stay in the row's ink, readable on a selected card.
      tone="neutral"
      data-work={work?.state}
      leading={leading}
      detail={recapLine(work?.recap.needsYou ?? work?.recap.happened, taskStatusWord(task))}
      // Unicron's unread square belongs to message rows; an inline row says it with a badge, apart from the state. A
      // Badge, so it sits in the badge's small mono type and never outweighs the title (it was bare body text).
      badge={work?.unread ? <Badge tone="neutral">New</Badge> : undefined}
      marks={task.gaming ? <GamingMark task={task} /> : undefined}
      menu={menu}
      action={action}
      // One bar for the plan, as far along as its steps (gap T5: no dashed cells).
      progress={steps ? { value: Math.max(0, steps.step - 1), min: 0, max: steps.of } : undefined}
    />
  );
}

type Look = (typeof STATE_LOOK)[keyof typeof STATE_LOOK];
export const StateMark = ({ look }: { look: Look }) => <Icon name={look.icon as IconName} label={look.label} tone={look.tone === "danger" ? "destructive" : look.tone === "neutral" || look.tone === "muted" ? "muted" : undefined} />;

/** What happened, in the server's words: why it failed, what it asks, the step it's on. The state's word until the server says. */
export function happened(task: TaskView): ReactNode {
  if (task.stopping) return "Stopping";
  if (task.state === "needs_you" && task.waiting?.kind === "question") return task.waiting.question;
  const words = task.work?.recap.happened ?? taskStatusWord(task);
  return task.state === "failed" ? <span className="text-critical-text">{words}</span> : words;
}

/** The row's line under its meta, unless it only says the state again ("Stopped." under "Stopped"). */
export function recapLine(recap: string | null | undefined, status: string): string | undefined {
  if (!recap) return undefined;
  const bare = (text: string) => text.replace(/^\+\s*/, "").replace(/[.\s]+$/, "").toLowerCase();
  return bare(recap) === bare(status) ? undefined : recap;
}

/**
 * A quiet row's state, in words after the project: `running 4 min`, `review`, `asked`, `queued`, or when it ended.
 * Minutes, never a mono clock (page review, shared fix 9).
 */
export function quietState(task: Pick<TaskView, "state" | "stopping" | "elapsedMs" | "waiting" | "updatedAt">): ReactNode {
  if (task.stopping) return "stopping";
  if (task.state === "queued") return "queued";
  if (task.state === "planned") return "planned";
  if (task.state === "needs_you") return task.waiting?.kind === "proposal" ? `review ${counted(task.waiting.files.length, "file")}` : <When at={task.updatedAt} prefix="asked" />;
  if (isTaskActive(task.state)) {
    if (task.elapsedMs === null) return "running";
    const minutes = Math.max(1, Math.round(task.elapsedMs / 60_000));
    return minutes < 60 ? `running ${minutes} min` : `running ${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  }
  return <When at={task.updatedAt} />;
}
