import { useEffect, useRef, useState, type ReactNode } from "react";
import { AdaptivePopover, AppFrameInset, FilterChip, Icon, ListRow } from "@unicron/ui";
import type { Doc, DocKind, UpdateDocRequest } from "@warpcore/contracts";
import { DOC_WORDS } from "../canvas/canvases";
import { useConversation } from "../chat/conversation-state";
import { UNTITLED } from "../chat/title";
import { ChatList } from "../shell/chat-picker";

const KINDS: { kind: DocKind; label: string; says: string }[] = [
  { kind: "canvas", label: "Canvas", says: "Shared work, for you and models to edit together." },
  { kind: "note", label: "Note", says: "Yours. A model sees it only if you add it to a message." },
];

/** Whether nobody has named it yet: it still has the title its kind started with. */
export const isUntitled = (doc: Pick<Doc, "title">) => Object.values(DOC_WORDS).some((words) => words.title === doc.title);

/** How long after the last letter the name is saved. */
const SAVE_AFTER_MS = 600;

/**
 * The doc's name, typed in place at the top of the page. It saves by itself; emptied, it goes back to the kind's own
 * title. Enter moves on to the text.
 */
function DocTitle({ doc, onRename, onEnter }: { doc: Doc; onRename: (title: string) => void; onEnter: () => void }) {
  const shown = isUntitled(doc) ? "" : doc.title;
  const [name, setName] = useState(shown);
  const latest = useRef({ name, doc, onRename });
  latest.current = { name, doc, onRename };
  const typing = useRef(false);
  // Renamed elsewhere (the menu, another kind): the field follows, unless it's being typed in.
  useEffect(() => {
    if (!typing.current) setName(shown);
  }, [shown]);

  const save = useRef(() => {
    if (!typing.current) return;
    typing.current = false;
    const now = latest.current;
    const title = now.name.trim() || DOC_WORDS[now.doc.kind].title;
    if (title !== now.doc.title) now.onRename(title);
  });
  useEffect(() => {
    if (!typing.current) return;
    const timer = setTimeout(() => save.current(), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [name]);
  // Left before the pause was over.
  useEffect(() => {
    const flush = save.current;
    return () => flush();
  }, []);

  return (
    <input
      data-part="title"
      aria-label="Title"
      className="w-full min-w-0 bg-transparent type-lead text-foreground outline-none placeholder:text-muted-foreground"
      placeholder={DOC_WORDS[doc.kind].title}
      maxLength={200}
      value={name}
      onChange={(e) => {
        typing.current = true;
        setName(e.target.value);
      }}
      onBlur={() => {
        save.current();
        if (!latest.current.name.trim()) setName("");
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        save.current();
        onEnter();
      }}
    />
  );
}

/** What kind of doc it is, and what that means. */
function KindChip({ doc, onChange }: { doc: Doc; onChange: (change: UpdateDocRequest) => void }) {
  const [open, setOpen] = useState(false);
  const pick = (kind: DocKind) => {
    setOpen(false);
    // One nobody named takes the new kind's own title with it.
    if (kind !== doc.kind) onChange({ kind, ...(isUntitled(doc) && { title: DOC_WORDS[kind].title }) });
  };
  const label = KINDS.find((k) => k.kind === doc.kind)!.label;
  return (
    <AdaptivePopover
      open={open}
      onOpenChange={setOpen}
      title="Kind"
      align="start"
      trigger={
        <FilterChip kind="button" aria-label={`Kind: ${label}`}>
          <span className="inline-flex items-center gap-1">
            <Icon name={doc.kind === "note" ? "notebook" : "document"} size="sm" />
            {label}
            <Icon name="chevron--down" size="sm" />
          </span>
        </FilterChip>
      }
    >
      <ul aria-label="Kind" className="flex flex-col">
        {KINDS.map((k) => (
          <ListRow
            key={k.kind}
            render={<li />}
            size="compact"
            selected={k.kind === doc.kind}
            title={k.label}
            detail={k.says}
            statusMark={k.kind === doc.kind ? { icon: "checkmark", label: "Selected", tone: "neutral" } : undefined}
            onClick={() => pick(k.kind)}
          />
        ))}
      </ul>
    </AdaptivePopover>
  );
}

/** Which chat it belongs to, or none. A work doc is only offered work chats. */
function ChatChip({ doc, chatTitle, onChange }: { doc: Doc; chatTitle: string | null | undefined; onChange: (change: UpdateDocRequest, chatTitle: string | null) => void }) {
  const { sessions } = useConversation();
  const [open, setOpen] = useState(false);
  const work = sessions.find((s) => s.id === doc.sessionId)?.partition === "work";
  const label = doc.sessionId ? (chatTitle ?? UNTITLED) : "No chat";
  return (
    <AdaptivePopover
      open={open}
      onOpenChange={setOpen}
      title="Chat"
      align="start"
      trigger={
        <FilterChip kind="button" keepCase aria-label={`Chat: ${label}`}>
          <span className="inline-flex min-w-0 items-center gap-1">
            <Icon name="chat" size="sm" />
            <span className="max-w-(--c-chat-bubble-max) truncate">{label}</span>
            <Icon name="chevron--down" size="sm" />
          </span>
        </FilterChip>
      }
    >
      <ChatList
        chats={work ? sessions.filter((s) => s.partition === "work") : sessions}
        value={doc.sessionId}
        none={work ? null : { icon: "close--outline", label: "No chat" }}
        onPick={(sessionId) => {
          setOpen(false);
          if (sessionId !== doc.sessionId) onChange({ sessionId }, sessions.find((s) => s.id === sessionId)?.title ?? null);
        }}
      />
    </AdaptivePopover>
  );
}

/**
 * The head of a doc being edited: its name is a field, and its kind and its chat are chips under it.
 * Unicron gap: AppFramePageHead has no title that can be typed in, so this stands in its place, in its type styles.
 */
export function DocEditHead({ doc, chatTitle, overline, actions, onChange, onEnter }: { doc: Doc; chatTitle: string | null | undefined; overline: ReactNode; actions: ReactNode; onChange: (change: UpdateDocRequest, chatTitle?: string | null) => void; onEnter: () => void }) {
  return (
    <AppFrameInset>
      <h1 className="sr-only">{doc.title}</h1>
      <div className="flex flex-col gap-3 pb-4">
        <div className="flex min-w-0 items-end justify-between gap-6">
          <div className="flex min-w-0 grow flex-col gap-1">
            <p className="type-overline truncate text-text-label">{overline}</p>
            <DocTitle key={doc.id} doc={doc} onRename={(title) => onChange({ title })} onEnter={onEnter} />
          </div>
          {actions}
        </div>
        <div className="flex min-w-0 flex-wrap gap-2">
          <KindChip doc={doc} onChange={onChange} />
          <ChatChip doc={doc} chatTitle={chatTitle} onChange={onChange} />
        </div>
      </div>
    </AppFrameInset>
  );
}
