import type { ReactNode } from "react";
import { Badge, buttonVariants, ListRow, StatusOrb } from "@unicron/ui";
import { isTaskActive, type Session, type TaskView } from "@warpcore/contracts";
import { sessionPath } from "../chat/route";
import { UNTITLED_CHAT } from "../chat/title";
import { runMinutes } from "../shell/format";
import { metaLine, When } from "../shell/when";
import { GamingMark } from "./gaming-mark";
import { happened, StateMark } from "./task-row";

/**
 * A row on the Board (design check decision 3): what happened under the title, then its project and when, at the
 * row's end on a desktop and on a third line on a phone, and the one thing to do about it.
 */
export function BoardRow({ task, project, phone, selected = false, href, menu, action }: { task: TaskView; project?: string; phone: boolean; selected?: boolean; href: string; menu?: ReactNode; action?: ReactNode }) {
  const running = isTaskActive(task.state) && task.state !== "queued" && !task.stopping;
  const place = metaLine(project, running && task.elapsedMs !== null ? runMinutes(task.elapsedMs) : <When at={task.updatedAt} />);
  const work = task.work;
  return (
    <ListRow
      role="listitem"
      data-task={task.id}
      data-state={task.state}
      data-work={work?.state}
      data-open={selected ? "" : undefined}
      metaStyle="plain"
      selected={selected}
      href={href}
      title={task.title}
      // Two lines: a question or a reason cut short can't be acted on.
      meta={<span className="line-clamp-2 type-caption whitespace-normal text-support-foreground">{happened(task)}</span>}
      detail={phone ? <span className="type-meta text-text-label">{place}</span> : undefined}
      status={phone ? undefined : place}
      leading={work && <StateMark task={task} />}
      badge={work?.unread ? <Badge tone="neutral">New</Badge> : undefined}
      marks={task.gaming ? <GamingMark task={task} /> : undefined}
      menu={menu}
      action={action}
      progress={running && task.progress ? { value: Math.max(0, task.progress.step - 1), min: 0, max: task.progress.of } : undefined}
    />
  );
}

/** A question asked in a chat, with no work of its own: what it asks, and the way to its chat to answer. */
export function ChatQuestionOnBoard({ chat, project, phone }: { chat: Session; project?: string; phone: boolean }) {
  const title = chat.title?.trim() || UNTITLED_CHAT;
  const place = metaLine(project, <When at={chat.updatedAt} />);
  return (
    <ListRow
      role="listitem"
      data-asking={chat.id}
      metaStyle="plain"
      href={sessionPath(chat.id)}
      title={title}
      meta={chat.question && <span className="line-clamp-2 type-caption whitespace-normal text-support-foreground">{chat.question.question}</span>}
      detail={phone ? <span className="type-meta text-text-label">{place}</span> : undefined}
      status={phone ? undefined : place}
      leading={<StatusOrb state="needs-you" size="sm" />}
      action={
        // In line with the rows that have a menu after their action, which shows on hover.
        <span className={phone ? undefined : "me-8"}>
          <a href={sessionPath(chat.id)} aria-label={`Answer: ${title}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
            Answer
          </a>
        </span>
      }
    />
  );
}
