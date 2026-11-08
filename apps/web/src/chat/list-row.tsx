import type { ReactNode } from "react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMain,
  ItemTitle,
} from "@unicron/ui";
import { searchWords, type Session } from "@warpcore/contracts";
import { UNTITLED } from "./title";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "4m", "3h", "2d", then a date: a list row has room for very little. */
export function ago(updatedAt: string, now = Date.now()) {
  const since = now - new Date(updatedAt).getTime();
  if (since < MINUTE) return "now";
  if (since < HOUR) return `${Math.floor(since / MINUTE)}m`;
  if (since < DAY) return `${Math.floor(since / HOUR)}h`;
  if (since < 7 * DAY) return `${Math.floor(since / DAY)}d`;
  return new Date(updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** The words searched for, marked in a message's text. React escapes what's in it, so it stays plain text. */
export function Highlighted({ text, query }: { text: string; query: string }) {
  const words = searchWords(query);
  if (words.length === 0) return <>{text}</>;
  const pattern = new RegExp(`(${words.join("|")})`, "giu");
  return (
    <>
      {text.split(pattern).map((part, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="rounded-sm bg-foreground/15 text-foreground">
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

export type RowAction = "rename" | "project" | "pin" | "archive" | "delete";

function Status({ session, unread, live, needsYou }: { session: Session; unread: boolean; live: boolean; needsYou: boolean }) {
  const state = live ? "running" : session.replyState;
  return (
    <>
      {needsYou && <span className="sr-only">Needs you · </span>}
      {state === "running" && <span>Running · </span>}
      {state === "failed" && <span className="text-destructive">Failed · </span>}
      {unread && state !== "running" && <span className="sr-only">Unread · </span>}
    </>
  );
}

export function ListRow({
  session,
  current,
  unread,
  needsYou = false,
  live,
  detail,
  onOpen,
  onAction,
}: {
  session: Session;
  current: boolean;
  unread: boolean;
  /** One of its tasks waits on a person. Shown in place of unread, since it asks for action. */
  needsYou?: boolean;
  /** A reply this window is following, which it knows about before the list next says so. */
  live: boolean;
  /** Something in place of the usual details, such as what a search matched. */
  detail?: ReactNode;
  onOpen: () => void;
  onAction: (action: RowAction) => void;
}) {
  return (
    <div role="listitem">
      <Item size="xs" data-selected={current ? "true" : undefined}>
        <ItemMain aria-current={current ? "page" : undefined} onClick={onOpen}>
          {/* ItemContent has no minimum width of its own, so a long title would run under the actions. */}
          <div className="min-w-0 flex-1">
            <ItemContent>
              <ItemTitle>
                {needsYou ? <span aria-hidden data-needs-you-dot className="size-2 shrink-0 rounded-full bg-warning" /> : unread && <span aria-hidden className="size-2 shrink-0 rounded-full bg-primary" />}
                {/* Not `truncate`: text that can't wrap makes the title as wide as all of it, whatever clips it. */}
                <span className="line-clamp-1 wrap-anywhere">{session.title ?? UNTITLED}</span>
              </ItemTitle>
              <ItemDescription>
                <Status session={session} unread={unread} live={live} needsYou={needsYou} />
                {detail ?? (
                  <>
                    {ago(session.updatedAt)}
                    {session.projectTag && ` · ${session.projectTag}`}
                    {session.partition === "work" && " · Work"}
                  </>
                )}
              </ItemDescription>
            </ItemContent>
          </div>
        </ItemMain>
        <ItemActions>
          {/* Always there on touch. With a mouse it waits for the row, and stays while its menu is open. */}
          <div className="pointer-fine:opacity-0 group-hover/item:opacity-100 focus-within:opacity-100 has-data-popup-open:opacity-100">
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Conversation actions" />}>
                <Icon name="more_horiz" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" width="auto">
                <DropdownMenuItem onClick={() => onAction("rename")}>
                  <Icon name="edit" />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onAction("project")}>
                  <Icon name="folder" />
                  Project
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onAction("pin")}>
                  <Icon name="keep" />
                  {session.pinnedAt ? "Unpin" : "Pin"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onAction("archive")}>
                  <Icon name={session.archivedAt ? "unarchive" : "archive"} />
                  {session.archivedAt ? "Unarchive" : "Archive"}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => onAction("delete")}>
                  <Icon name="delete" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </ItemActions>
      </Item>
    </div>
  );
}
