import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { BlockNoteEditor } from "@blocknote/core";
import { CommentsExtension, type ThreadData, type ThreadStore } from "@blocknote/core/comments";
import { useExtensionState } from "@blocknote/react";
import { Button, ConfirmDialog, Icon, ListRow, SectionHeader } from "@unicron/ui";
import { count } from "../shell/format";
import { CommentBox, CommentQuote, CommentThread, type ThreadComment } from "./comment-thread";
import { bodyFromText, sortThreads, standing, textFromBody } from "./comment-threads";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the comments code is the same for any schema
type AnyEditor = BlockNoteEditor<any, any, any>;

/** What the comments tell whoever holds the editor: how many threads are open, whether they show, and a way to show or hide them. */
export type CommentsReport = { open: number; expanded: boolean; toggle: () => void };

/**
 * Where the comments sit (Warpcore U-18). `column`: beside the text, when the reader has 880 px or
 * more; the reader's head button shows or hides it, and the reader remembers which. `dock`: under
 * the editor, at most half its height, behind a 48 px bar; `grab` adds the phone's grabber, which
 * drags it shut.
 */
export type CommentsLayout = { kind: "column"; shown: boolean; onShown: (shown: boolean) => void } | { kind: "dock"; grab?: boolean };

/** How far down the grabber is dragged before the dock lets go. */
const DRAG_SHUT = 48;

/**
 * A canvas's comments: writing one on the selected text, the list of threads in the order they sit
 * in the doc (then the resolved ones), and one thread with its replies. Threads live in the doc
 * (`YjsThreadStore`), so they sync and save with it.
 */
export function CanvasComments({ editor, store, viewer, layout, onReport }: { editor: AnyEditor; store: ThreadStore; viewer: string; layout: CommentsLayout; onReport?: (report: CommentsReport | null) => void }) {
  const comments = editor.getExtension(CommentsExtension)!;
  const { pendingComment, selectedThreadId, threadPositions } = useExtensionState(CommentsExtension, { editor });
  const [threads, setThreads] = useState<ReadonlyMap<string, ThreadData>>(() => new Map(store.getThreads()));
  const [listing, setListing] = useState(false);
  // Kept when the writing view closes, because tapping the canvas shouldn't throw away what you wrote.
  const [draft, setDraft] = useState("");
  const [deleting, setDeleting] = useState<{ thread: ThreadData; comment: ThreadComment } | null>(null);

  useEffect(() => {
    setThreads(new Map(store.getThreads()));
    return store.subscribe((next) => setThreads(new Map(next)));
  }, [store]);

  const { open, resolved } = sortThreads(threads.values(), threadPositions);
  const selected = [...open, ...resolved].find((thread) => thread.id === selectedThreadId);
  const column = layout.kind === "column";

  const quoteOf = (thread: ThreadData) => {
    const at = threadPositions.get(thread.id);
    return at ? editor.prosemirrorState.doc.textBetween(at.from, at.to, " ") : null;
  };
  const shownComments = (thread: ThreadData): ThreadComment[] =>
    standing(thread).map((comment) => ({ id: comment.id, author: comment.userId === viewer ? "You" : comment.userId, at: comment.createdAt, text: textFromBody(comment.body) }));

  // Choosing a thread marks its text and scrolls it to the middle of the editor.
  const choose = (thread: ThreadData) => {
    comments.selectThread(thread.id, false);
    // BlockNote's own scroll assumes an element, and this can be a run of text.
    const at = threadPositions.get(thread.id);
    if (!at) return;
    const node = editor.prosemirrorView?.domAtPos(at.from).node;
    (node instanceof Element ? node : node?.parentElement)?.scrollIntoView({ block: "center" });
  };
  const backToList = () => {
    comments.selectThread(undefined, false);
    setListing(true);
  };

  const send = async () => {
    await comments.createThread({ initialComment: { body: bodyFromText(draft) } });
    setDraft("");
    comments.stopPendingComment();
    editor.setTextCursorPosition(editor.getTextCursorPosition().block, "end");
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    const { thread, comment } = deleting;
    if (standing(thread).length > 1) await store.deleteComment({ threadId: thread.id, commentId: comment.id });
    else {
      await store.deleteThread({ threadId: thread.id });
      comments.selectThread(undefined, false);
      setListing(true);
    }
  };

  const busy = Boolean(pendingComment) || Boolean(selected);
  // A hidden column comes out when there's something to write or a thread was picked on the text.
  const shown = column ? layout.shown : busy || listing;
  const onShown = column ? layout.onShown : null;
  useEffect(() => {
    if (busy && onShown && !shown) onShown(true);
  }, [busy, onShown, shown]);

  const toggle = () => {
    if (column) {
      layout.onShown(!layout.shown);
      return;
    }
    if (pendingComment) comments.stopPendingComment();
    else if (selected) comments.selectThread(undefined, false);
    setListing(!shown);
  };

  // The reader's head button stands for these too.
  const latestToggle = useRef(toggle);
  latestToggle.current = toggle;
  const openCount = open.length;
  useEffect(() => {
    onReport?.({ open: openCount, expanded: shown, toggle: () => latestToggle.current() });
  }, [shown, onReport, openCount]);
  useEffect(() => () => onReport?.(null), [onReport]);

  const row = (thread: ThreadData) => {
    const first = shownComments(thread)[0];
    const quote = quoteOf(thread);
    return (
      <ListRow
        key={thread.id}
        render={<li />}
        size="compact"
        onClick={() => choose(thread)}
        title={<span className="block truncate">{first?.text}</span>}
        detail={<span className="block truncate">{quote ?? "The text this was on is gone."}</span>}
      />
    );
  };

  const view = pendingComment ? (
    <div data-part="comment-writing" className="flex flex-col gap-3">
      <CommentQuote text={editor.getSelectedText()} />
      <CommentBox
        autoFocus
        label="Write a comment"
        submit="Comment"
        value={draft}
        onChange={setDraft}
        onSubmit={() => void send()}
        onCancel={() => {
          setDraft("");
          comments.stopPendingComment();
        }}
      />
    </div>
  ) : selected ? (
    <CommentThread
      key={selected.id}
      quote={quoteOf(selected)}
      comments={shownComments(selected)}
      resolved={selected.resolved}
      onBack={backToList}
      onReply={(text) => void store.addComment({ threadId: selected.id, comment: { body: bodyFromText(text) } })}
      onResolve={() => {
        // BlockNote lets go of a resolved thread. The list says where it went, and has the way back.
        setListing(true);
        void store.resolveThread({ threadId: selected.id });
      }}
      onReopen={() => void store.unresolveThread({ threadId: selected.id })}
      onDelete={(comment) => setDeleting({ thread: selected, comment })}
    />
  ) : (
    <div data-part="comment-list" className="flex flex-col gap-4">
      {open.length > 0 ? <ul className="flex flex-col">{open.map(row)}</ul> : <p className="type-caption text-muted-foreground">Select some text, then Add comment.</p>}
      {resolved.length > 0 && (
        <div className="flex flex-col gap-2">
          <SectionHeader title="Resolved" level={3} />
          <ul className="flex flex-col">{resolved.map(row)}</ul>
        </div>
      )}
    </div>
  );

  const last = deleting !== null && standing(deleting.thread).length <= 1;
  const asking = (
    <ConfirmDialog
      open={deleting !== null}
      onOpenChange={(next) => !next && setDeleting(null)}
      title="Delete this comment?"
      description={last ? "It's the last one in its thread, so the thread goes too, on every device." : "It will be gone for good, on every device."}
      confirmLabel="Delete"
      tone="destructive"
      onConfirm={confirmDelete}
    />
  );

  if (column) {
    if (!layout.shown) return asking;
    return (
      <section aria-label="Comments" data-part="comments-column" className="box-content flex w-(--c-comments-column) min-h-0 shrink-0 flex-col gap-4 overflow-y-auto px-4 pt-2 pb-6 rule-l pointer-fine:fade-y [--fade-y-keep:var(--stroke-rule)]">
        <SectionHeader title="Comments" />
        {view}
        {asking}
      </section>
    );
  }

  return (
    <section aria-label="Comments" data-part="comments-dock" className={layout.grab ? "flex max-h-(--c-comments-dock-phone) shrink-0 flex-col rule-t" : "flex max-h-1/2 shrink-0 flex-col pe-3 rule-t"}>
      <DockBar open={open.length} expanded={shown} onToggle={toggle} grab={layout.grab ?? false} />
      {shown && <div className="flex min-h-0 flex-col overflow-y-auto px-4 pb-4 pointer-fine:fade-y">{view}</div>}
      {asking}
    </section>
  );
}

/**
 * The dock's bar: 48 tall, "Comments" with the open count, `aria-expanded`. On a phone a grabber
 * sits on it, and dragging down past 48 px shuts the dock; the bar's press is the way without the gesture.
 */
function DockBar({ open, expanded, onToggle, grab }: { open: number; expanded: boolean; onToggle: () => void; grab: boolean }) {
  const from = useRef<number | null>(null);
  const down = (e: ReactPointerEvent) => {
    if (!expanded) return;
    from.current = e.clientY;
  };
  const move = (e: ReactPointerEvent) => {
    if (from.current === null || e.clientY - from.current < DRAG_SHUT) return;
    from.current = null;
    onToggle();
  };
  const up = () => {
    from.current = null;
  };
  return (
    <div data-part="comments-bar" className={grab ? "flex flex-col touch-none" : "flex flex-col"} onPointerDown={grab ? down : undefined} onPointerMove={grab ? move : undefined} onPointerUp={grab ? up : undefined} onPointerCancel={grab ? up : undefined}>
      {grab && (
        <div aria-hidden className="flex justify-center pt-2">
          <span className="h-1 w-9 bg-(--c-sheet-handle)" />
        </div>
      )}
      <Button variant="ghost" size="lg" block aria-expanded={expanded} onClick={onToggle}>
        Comments
        {open > 0 && (
          <span className="type-meta text-muted-foreground">
            {count(open)}
            <span className="sr-only"> open</span>
          </span>
        )}
        <Icon name={expanded ? "chevron--down" : "chevron--up"} />
      </Button>
    </div>
  );
}
