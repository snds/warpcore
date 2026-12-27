import { useId, useMemo, useState } from "react";
import { AdaptivePopover, Button, Command, CommandGroup, CommandInput, CommandItem, CommandList, Field, FieldDescription, FieldLabel, Icon, type IconName } from "@unicron/ui";
import type { Session } from "@warpcore/contracts";
import { useConversation } from "../chat/conversation-state";
import { UNTITLED } from "../chat/title";
import { When } from "./when";

/** The picker's first row: a chat that doesn't exist yet, made when the form is sent. */
export const NEW_CHAT = "New chat";

const newestFirst = (a: Session, b: Session) => b.updatedAt.localeCompare(a.updatedAt);

/** The list a chat is picked from: one row for none of them, then every chat, newest first. Typing narrows them. */
export function ChatList({ chats, value, none, onPick }: { chats: readonly Session[]; value: string | null; none: { icon: IconName; label: string } | null; onPick: (chat: string | null) => void }) {
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase();
  const shown = useMemo(() => [...chats].sort(newestFirst).filter((s) => !words || (s.title ?? UNTITLED).toLowerCase().includes(words)), [chats, words]);
  return (
    // The list is filtered here, not by the command list, so the first row stays first and chats keep their order.
    <Command label="Chat" shouldFilter={false}>
      <CommandInput aria-label="Find a chat" placeholder="Find a chat" value={query} onValueChange={setQuery} />
      <CommandList>
        <CommandGroup>
          {none && (
            <CommandItem value="new" onSelect={() => onPick(null)} aria-current={value === null ? "true" : undefined}>
              <Icon name={none.icon} />
              {none.label}
            </CommandItem>
          )}
          {shown.map((s) => (
            <CommandItem key={s.id} value={s.id} onSelect={() => onPick(s.id)} aria-current={value === s.id ? "true" : undefined}>
              <span className="min-w-0 flex-1 truncate">{s.title ?? UNTITLED}</span>
              <span className="shrink-0 type-meta text-muted-foreground">
                <When at={s.updatedAt} />
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
        {words && shown.length === 0 && <p className="px-3 py-2 type-caption text-muted-foreground">No chat has that name.</p>}
      </CommandList>
    </Command>
  );
}

/**
 * Which chat something belongs to: a task. It looks like a field and opens a list, in a
 * popover (a sheet on a phone). "New chat" is first, then every chat, newest first; typing narrows
 * them. `value` is a chat's id, or null for a new chat.
 */
export function ChatPicker({
  value,
  onChange,
  helper,
  disabled = false,
  also,
}: {
  value: string | null;
  onChange: (chat: string | null) => void;
  /** One line under the field: what choosing a chat means here. */
  helper?: string;
  disabled?: boolean;
  /** A chat made a moment ago, which the app's own list may not hold yet. */
  also?: Session | null;
}) {
  const { sessions } = useConversation();
  const [open, setOpen] = useState(false);
  const labelId = useId();
  const valueId = useId();
  const helperId = useId();

  const chats = useMemo(() => (also && !sessions.some((s) => s.id === also.id) ? [also, ...sessions] : sessions), [also, sessions]);
  const chosen = value ? (chats.find((s) => s.id === value) ?? null) : null;

  const pick = (chat: string | null) => {
    onChange(chat);
    setOpen(false);
  };

  return (
    <Field>
      <FieldLabel id={labelId}>Chat</FieldLabel>
      <AdaptivePopover
        open={open}
        onOpenChange={setOpen}
        title="Chat"
        align="start"
        trigger={
          <Button type="button" variant="outline" block disabled={disabled} aria-haspopup="dialog" aria-labelledby={`${labelId} ${valueId}`} aria-describedby={helper ? helperId : undefined}>
            <span id={valueId} className="min-w-0 flex-1 truncate text-left">
              {value === null ? NEW_CHAT : (chosen?.title ?? UNTITLED)}
            </span>
            <Icon name="chevron--down" data-icon="inline-end" />
          </Button>
        }
      >
        <ChatList chats={chats} value={value} none={{ icon: "add", label: NEW_CHAT }} onPick={pick} />
      </AdaptivePopover>
      {helper && <FieldDescription id={helperId}>{helper}</FieldDescription>}
    </Field>
  );
}
