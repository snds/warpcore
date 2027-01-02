import type { MouseEvent, ReactNode } from "react";
import { Badge, buttonVariants, SectionHeader, StatusOrb } from "@unicron/ui";
import type { Session, TaskView } from "@warpcore/contracts";
import { sessionPath, taskPath } from "../chat/route";
import { UNTITLED_CHAT } from "../chat/title";
import { counted } from "../shell/format";
import { metaLine, When } from "../shell/when";
import { GamingMark } from "./gaming-mark";
import { quietState, StateMark } from "./task-row";
import type { WorkGroup } from "./work-groups";

export type BoardGroup = { group: WorkGroup; title: string; tasks: readonly TaskView[]; chats: readonly Session[] };

/** What it needs or where it stands, in a word or two: the quick look has the rest. */
function standing(task: TaskView): ReactNode {
  if (task.state === "failed") return <span className="text-critical-text">Failed</span>;
  if (task.waiting?.kind === "question") return "Asks a question";
  if (task.waiting?.kind === "proposal") return `${counted(task.waiting.files.length, "file")} to review`;
  return quietState(task);
}

/**
 * The Board as columns, one for each of Home's groups (Warpcore navigation canvas, call 6). All four always stand, so
 * a group is always in the same place; each scrolls by itself under its name. Nothing is dragged: work moves itself.
 */
export function BoardColumns({ groups, capped, nameOf, onOpen, actionFor }: { groups: readonly BoardGroup[]; capped: boolean; nameOf: (id: string | null | undefined) => string | undefined; onOpen: (task: TaskView) => void; actionFor: (task: TaskView) => ReactNode }) {
  return (
    <div className="grid min-h-0 flex-1 auto-cols-[minmax(--spacing(56),1fr)] grid-flow-col gap-3 overflow-x-auto">
      {groups.map(({ group, title, tasks, chats }) => {
        const all = tasks.length + chats.length;
        return (
          <section key={group} data-board-group={group} aria-label={title} className="row-group flex min-h-0 min-w-0 flex-col">
            <div className="px-4 pt-2">
              <SectionHeader title={title} count={capped ? `${all}+` : all} />
            </div>
            <div role="list" aria-label={title} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pt-2 pb-4 pointer-fine:fade-y">
              {chats.map((chat) => {
                const name = chat.title?.trim() || UNTITLED_CHAT;
                return (
                  <BoardCard
                    key={chat.id}
                    data-asking={chat.id}
                    href={sessionPath(chat.id)}
                    title={name}
                    mark={<StatusOrb state="needs-you" size="sm" />}
                    line={metaLine(nameOf(chat.projectId), "Asks a question")}
                    action={
                      <a href={sessionPath(chat.id)} aria-label={`Answer: ${name}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                        Answer
                      </a>
                    }
                  />
                );
              })}
              {tasks.map((task) => (
                <BoardCard
                  key={task.id}
                  data-task={task.id}
                  data-state={task.state}
                  href={taskPath(task.id)}
                  onOpen={() => onOpen(task)}
                  title={task.title}
                  mark={<StateMark task={task} />}
                  badge={task.work?.unread ? <Badge tone="neutral">New</Badge> : undefined}
                  line={
                    <>
                      {metaLine(nameOf(task.projectId), group === "done" ? <When at={task.updatedAt} /> : standing(task))}
                      {task.gaming && <GamingMark task={task} />}
                    </>
                  }
                  action={actionFor(task)}
                />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/**
 * One piece of work. The whole card opens it, except its button. A plain press opens the quick look; a new tab or
 * window goes to the work's own page. Unicron has no card yet (a gap sent to it), so this is drawn from its tokens.
 */
function BoardCard({ href, onOpen, title, mark, badge, line, action, ...data }: { href: string; onOpen?: () => void; title: string; mark: ReactNode; badge?: ReactNode; line: ReactNode; action?: ReactNode; "data-task"?: string; "data-state"?: string; "data-asking"?: string }) {
  const onClick = onOpen
    ? (event: MouseEvent<HTMLElement>) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        onOpen();
      }
    : undefined;
  return (
    <div role="listitem" {...data} className="relative flex shrink-0 flex-col gap-2 rounded-md border border-border bg-background p-3 hover:border-border-strong">
      <div className="flex items-start gap-2">
        <span className="flex h-5 shrink-0 items-center">{mark}</span>
        <a href={href} onClick={onClick} className="line-clamp-3 min-w-0 flex-1 rounded-md type-ui-emphasis text-text-body outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring">
          {title}
        </a>
        {badge}
      </div>
      <span className="type-caption text-muted-foreground">{line}</span>
      {action && <div className="relative z-1 self-start">{action}</div>}
    </div>
  );
}
