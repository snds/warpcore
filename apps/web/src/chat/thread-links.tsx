import { Icon, StatusDot, statusDotCopy, type StatusDotKind } from "@unicron/ui";
import type { Session, ThreadLink } from "@warpcore/contracts";
import { useConversation } from "./conversation-state";
import { expertIn } from "./expert-icons";
import { useOwnExperts } from "./own-experts";
import { useThreadHref } from "./thread-href";
import { UNTITLED_CHAT } from "./title";

/** How a thread stands, from what the chat list says of it. Finished is a check: it says the turn ended, not that all is well. */
export function threadStanding(thread: Session | undefined): StatusDotKind | "finished" | null {
  if (!thread) return null;
  if (thread.needsYou || thread.asking) return "needs-you";
  if (thread.replyState === "running" || thread.working || thread.waitingFor?.length) return "working";
  if (thread.replyState === "failed" || thread.ask === "failed") return "failed";
  return thread.ask === "done" ? "finished" : null;
}

/**
 * The threads a message is tied to, on a line that turns into it (coordination canvas, Inside one project): the chat
 * its words came from above it, and the ones it started below, each with how it stands. A thread that's gone keeps
 * its name and leads nowhere.
 */
export function ThreadLinks({ threads, way, theirs = false }: { threads: readonly ThreadLink[]; way: ThreadLink["way"]; /** Over a message on the person's side. */ theirs?: boolean }) {
  const { sessions } = useConversation();
  const hrefOf = useThreadHref();
  const expertsOf = threads.map((it) => sessions.find((one) => one.id === it.id)?.expert);
  const own = useOwnExperts(expertsOf.some((id) => id && !expertIn(id)));
  const shown = threads.filter((it) => it.way === way);
  if (shown.length === 0) return null;
  return (
    <ul aria-label={way === "from" ? "From" : "Threads"} data-thread-links={way} className={`flex min-w-0 flex-col ${theirs ? "items-end" : "items-start"}`}>
      {shown.map(({ id, title }) => {
        const thread = sessions.find((it) => it.id === id);
        const expert = expertIn(thread?.expert, own);
        const standing = way === "started" ? threadStanding(thread) : null;
        const line = (
          <>
            {/* Up to the message it came from, or down from the one that started it. */}
            <svg aria-hidden width="16" height="28" viewBox="0 0 16 28" fill="none" stroke="currentColor" className="shrink-0 opacity-50">
              <path d={way === "from" ? "M4 28v-8q0-6 6-6h6" : "M4 0v8q0 6 6 6h6"} />
            </svg>
            <Icon name={expert?.icon ?? "chat"} size="sm" />
            <span className="truncate">
              {thread?.title?.trim() || title || UNTITLED_CHAT}
              {expert && <span className="sr-only">{expert.name}</span>}
            </span>
            {standing === "finished" ? <Icon name="checkmark" size="sm" /> : standing ? <StatusDot kind={standing} /> : null}
            {standing === "working" && thread?.waitingFor?.length ? (
              <span className="shrink-0 type-caption">{`Waiting for ${thread.waitingFor.join(", ")}`}</span>
            ) : (
              standing && <span className="sr-only">{standing === "finished" ? "Finished" : statusDotCopy[standing]}</span>
            )}
          </>
        );
        const look = "flex max-w-full items-center gap-2 rounded-md px-2 type-ui text-text-secondary";
        return (
          <li key={id} className="max-w-full">
            {thread ? (
              <a href={hrefOf(id)} className={`${look} hover:bg-state-hover hover:text-text-body`}>
                {line}
              </a>
            ) : (
              <span className={look}>{line}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
