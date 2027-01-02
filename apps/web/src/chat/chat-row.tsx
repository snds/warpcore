import { createContext, useContext, type ReactNode } from "react";
import { DropdownMenuItem, DropdownMenuSeparator, Icon, ListRow, NavMark, SwipeRow, type ListRowStatusMark, type NavMarkResolved, type SwipeRowAction, StatusLabel } from "@unicron/ui";
import type { Session } from "@warpcore/contracts";
import { useLongPress } from "../shell/long-press";
import { metaLine, When } from "../shell/when";
import { useNeedsYou } from "../tasks/tasks-state";
import { useConversation } from "./conversation-state";
import { UNTITLED_CHAT } from "./title";

export type RowAction = "rename" | "project" | "pin" | "archive" | "link" | "delete";

/**
 * What the list around a chat row does for it: run a menu action (its dialogs live in the list, its Undo in a
 * toast), and hear that a chat was chosen (a sheet closes). A row outside any list, in Search say, has
 * neither: it still opens its chat, and shows no menu.
 */
export type ChatRowHost = {
  onAction?: (session: Session, action: RowAction) => void;
  onChosen?: (session: Session) => void;
  /**
   * The row's swipes, on a touch screen (Warpcore U-06): Pin or Unpin to the right, More then Archive (or
   * Unarchive) to the left. Unicron's SwipeRow puts each in the row's menu too, so the menu then holds only
   * what the swipes don't: Rename, Project and Delete. Delete is never on a swipe.
   */
  swipe?: (session: Session) => { leading: SwipeRowAction; trailing: SwipeRowAction[] } | null;
  /** A long press with a finger (coverage canvas, decision 3): the row's whole menu, as a sheet. */
  onLongPress?: (session: Session) => void;
  /** The 270 column: a status shows as a mark with its word as its name, so the one-line title keeps its room (Warpcore 18). */
  narrow?: boolean;
};

type Status = "Needs you" | "Running" | "Failed";
/** A status as a mark in the narrow column: a glyph whose meaning holds without the word. */
const STATUS_MARK: Record<Status, ListRowStatusMark> = {
  "Needs you": { icon: "warning--alt", label: "Needs you", tone: "needs-you" },
  Running: { icon: "renew", label: "Running", tone: "live" },
  Failed: { icon: "error", label: "Failed", tone: "critical" },
};

const ChatRowHostContext = createContext<ChatRowHost>({});
export const ChatRowHostProvider = ChatRowHostContext.Provider;

/** Unicron's own square mark, as its nav items draw one. */
const UNREAD: NavMarkResolved = { kind: "square", tone: "neutral", words: "Unread" };

/**
 * One chat, in any list of chats: its title, then `3h · Lockdown · Work`, and one status word
 * when it has one. Needs you comes before Running, which comes before Failed. A chat with a reply
 * the person hasn't seen carries a square after its title. The row is a link to the chat. In
 * Search, which finds archived chats too, an archived one ends its line with `· archived`.
 */
export function ChatRow({
  session,
  selected = false,
  href,
  snippet,
  sayArchived = false,
}: {
  session: Session;
  selected?: boolean;
  href: string;
  /** What a search matched, in place of nothing. */
  snippet?: ReactNode;
  /** Among chats that aren't all archived (Search), an archived one says so at the end of its meta line. */
  sayArchived?: boolean;
}) {
  const { unread, live } = useConversation();
  // What the tasks say now, once known, since an answer here clears it before the list is next fetched.
  const waiting = useNeedsYou().sessions;
  const host = useContext(ChatRowHostContext);
  // A task waiting on the person, or the chat's own ask form (audit G4).
  const needsYou = (waiting ? waiting.has(session.id) : session.needsYou) || session.asking;
  // A reply this window follows is known here before the list next says so.
  const running = live?.reply.sessionId === session.id || session.replyState === "running";
  const status: Status | undefined = needsYou ? "Needs you" : running ? "Running" : session.replyState === "failed" ? "Failed" : undefined;
  const marked = host.narrow && status !== undefined;
  const isUnread = unread.has(session.id) && !selected;
  const act = host.onAction;
  const swipe = host.swipe?.(session) ?? null;
  const press = useLongPress(host.onLongPress ? () => host.onLongPress!(session) : undefined);
  const row = (
    <ListRow
      metaStyle="plain"
      selected={selected}
      current="page"
      href={href}
      onClick={() => host.onChosen?.(session)}
      title={
        // One line. With no status word beside it, a mouse's overflow button comes up over the row's end, so the title makes room for it then.
        <span className={`line-clamp-1 wrap-anywhere ${act && (!status || marked) ? "pointer-fine:group-focus-within/chat-row:me-8 pointer-fine:group-hover/chat-row:me-8 pointer-fine:group-has-aria-expanded/chat-row:me-8" : ""}`}>{session.title ?? UNTITLED_CHAT}</span>
      }
      meta={metaLine(<When at={session.updatedAt} />, session.projectTag, session.partition === "work" && "Work", sayArchived && session.archivedAt && "archived")}
      // One status style: a small mark and a word, purple only for Needs you (page review, shared fix 8).
      // Running stays a word: its mark would turn without end in a list.
      status={marked || !status ? undefined : status === "Running" ? status : <StatusLabel state={status === "Needs you" ? "needs-you" : "failed"}>{status}</StatusLabel>}
      statusMark={marked ? STATUS_MARK[status] : undefined}
      tone={!needsYou && running ? "live" : "neutral"}
      detail={snippet}
      marks={
        isUnread ? (
          <>
            <NavMark mark={UNREAD} placement="inline" />
            <span className="sr-only">Unread</span>
          </>
        ) : undefined
      }
      menuLabel="Conversation actions"
      menu={
        act ? (
          <>
            <DropdownMenuItem onClick={() => act(session, "rename")}>
              <Icon name="edit" />
              Rename
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => act(session, "project")}>
              <Icon name="folder" />
              Project
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => act(session, "link")}>
              <Icon name="link" />
              Copy link
            </DropdownMenuItem>
            {!swipe && (
              <>
                <DropdownMenuItem onClick={() => act(session, "pin")}>
                  <Icon name="pin" />
                  {session.pinnedAt ? "Unpin" : "Pin"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => act(session, "archive")}>
                  <Icon name={session.archivedAt ? "reset" : "archive"} />
                  {session.archivedAt ? "Unarchive" : "Archive"}
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => act(session, "delete")}>
              <Icon name="trash-can" />
              Delete
            </DropdownMenuItem>
          </>
        ) : undefined
      }
    />
  );

  return (
    // The wrapper is the list item, and lets the title know when the row is pointed at or holds focus.
    <div role="listitem" className="group/chat-row" {...press} data-session={session.id} data-status={needsYou ? "needs-you" : running ? "running" : (session.replyState ?? undefined)}>
      {swipe ? (
        <SwipeRow leading={swipe.leading} trailing={swipe.trailing}>
          {row}
        </SwipeRow>
      ) : (
        row
      )}
    </div>
  );
}
