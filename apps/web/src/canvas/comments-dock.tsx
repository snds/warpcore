import { useEffect, useRef, useState } from "react";
import type { BlockNoteEditor } from "@blocknote/core";
import { CommentsExtension, type ThreadData, type ThreadStore } from "@blocknote/core/comments";
import { useExtensionState } from "@blocknote/react";
import { Badge, Button, Dialog, DialogAction, DialogActions, DialogContent, DialogDescription, DialogHeader, DialogTitle, Item, ItemContent, ItemDescription, ItemGroup, ItemMain, ItemTitle } from "@unicron/ui";
import { CommentBox, CommentQuote, CommentThread, type ThreadComment } from "./comment-thread";
import { bodyFromText, sortThreads, standing, textFromBody } from "./comment-threads";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the comments code is the same for any schema
type AnyEditor = BlockNoteEditor<any, any, any>;

/**
 * Comments, docked under the canvas rather than floating over it. The canvas already sits in a narrow
 * panel, a phone's full-screen sheet, or beside a fold, and a card over the text doesn't fit any of them.
 */
/** What the dock tells whoever holds the editor: how many threads are open, whether it's open, and a way to open or close it. */
export type CommentsReport = { open: number; expanded: boolean; toggle: () => void };

export function CommentsDock({ editor, store, viewer, onReport }: { editor: AnyEditor; store: ThreadStore; viewer: string; onReport?: (report: CommentsReport | null) => void }) {
  const comments = editor.getExtension(CommentsExtension)!;
  const { pendingComment, selectedThreadId, threadPositions } = useExtensionState(CommentsExtension, { editor });
  const [threads, setThreads] = useState<ReadonlyMap<string, ThreadData>>(() => new Map(store.getThreads()));
  const [listing, setListing] = useState(false);
  // Kept if the composer closes, because tapping the canvas shouldn't throw away what you wrote.
  const [draft, setDraft] = useState("");
  const [deleting, setDeleting] = useState<{ thread: ThreadData; comment: ThreadComment } | null>(null);

  useEffect(() => {
    setThreads(new Map(store.getThreads()));
    return store.subscribe((next) => setThreads(new Map(next)));
  }, [store]);

  const { open, resolved } = sortThreads(threads.values(), threadPositions);
  const selected = [...open, ...resolved].find((thread) => thread.id === selectedThreadId);

  const quoteOf = (thread: ThreadData) => {
    const at = threadPositions.get(thread.id);
    return at ? editor.prosemirrorState.doc.textBetween(at.from, at.to, " ") : null;
  };
  const shownComments = (thread: ThreadData): ThreadComment[] =>
    standing(thread).map((comment) => ({ id: comment.id, author: comment.userId === viewer ? "You" : comment.userId, at: comment.createdAt, text: textFromBody(comment.body) }));

  const choose = (thread: ThreadData) => {
    comments.selectThread(thread.id, false);
    // BlockNote's own scroll assumes an element, and this can be a run of text.
    const at = threadPositions.get(thread.id);
    if (!at) return;
    const node = editor.prosemirrorView?.domAtPos(at.from).node;
    (node instanceof Element ? node : node?.parentElement)?.scrollIntoView({ block: "center" });
  };

  const send = async () => {
    await comments.createThread({ initialComment: { body: bodyFromText(draft) } });
    setDraft("");
    comments.stopPendingComment();
    editor.setTextCursorPosition(editor.getTextCursorPosition().block, "end");
  };

  const confirmDelete = () => {
    if (!deleting) return;
    const { thread, comment } = deleting;
    if (standing(thread).length > 1) void store.deleteComment({ threadId: thread.id, commentId: comment.id });
    else {
      void store.deleteThread({ threadId: thread.id });
      comments.selectThread(undefined, false);
    }
    setDeleting(null);
  };

  const expanded = pendingComment || Boolean(selected) || listing;
  const toggle = () => {
    if (pendingComment) comments.stopPendingComment();
    else if (selected) {
      comments.selectThread(undefined, false);
      setListing(true);
    } else setListing((now) => !now);
  };

  // The reader's head has a comments button too (Warpcore U-17). It opens and closes this dock until C3's column.
  const latestToggle = useRef(toggle);
  latestToggle.current = toggle;
  const openCount = open.length;
  useEffect(() => {
    onReport?.({ open: openCount, expanded, toggle: () => latestToggle.current() });
  }, [expanded, onReport, openCount]);
  useEffect(() => () => onReport?.(null), [onReport]);

  const row = (thread: ThreadData) => {
    const first = shownComments(thread)[0];
    return (
      <div key={thread.id}>
        <Item size="xs">
          <ItemMain onClick={() => choose(thread)}>
            <div className="min-w-0 flex-1">
              <ItemContent>
                <ItemTitle>
                  <span className="line-clamp-1 wrap-anywhere">{first?.text}</span>
                </ItemTitle>
                <ItemDescription>
                  <span className="line-clamp-1 wrap-anywhere">{quoteOf(thread) ?? "The text this was on is gone."}</span>
                </ItemDescription>
              </ItemContent>
            </div>
          </ItemMain>
        </Item>
      </div>
    );
  };

  return (
    <section aria-label="Comments" className="flex max-h-1/2 shrink-0 flex-col border-t">
      <div className="flex shrink-0 items-center gap-2 p-2">
        <Button variant="ghost" size="sm" aria-expanded={expanded} onClick={toggle}>
          Comments
          {open.length > 0 && (
            <Badge variant="secondary">
              {open.length}
              <span className="sr-only"> open</span>
            </Badge>
          )}
        </Button>
      </div>
      {expanded && (
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-3 pb-3">
          {pendingComment ? (
            <>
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
            </>
          ) : selected ? (
            <CommentThread
              key={selected.id}
              quote={quoteOf(selected)}
              comments={shownComments(selected)}
              resolved={selected.resolved}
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
            <>
              {open.length > 0 ? <ItemGroup>{open.map(row)}</ItemGroup> : <p className="text-sm text-muted-foreground">Select some text, then choose Add comment.</p>}
              {resolved.length > 0 && (
                <>
                  <h3 className="text-xs font-medium text-muted-foreground">Resolved</h3>
                  <ItemGroup>{resolved.map(row)}</ItemGroup>
                </>
              )}
            </>
          )}
        </div>
      )}
      {deleting && (
        <Dialog open onOpenChange={(next) => !next && setDeleting(null)}>
          <DialogContent showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>Delete this comment?</DialogTitle>
              <DialogDescription>{standing(deleting.thread).length > 1 ? "It will be gone for good, on every device." : "It's the last one in its thread, so the thread goes too, on every device."}</DialogDescription>
            </DialogHeader>
            <DialogActions>
              <DialogAction kind="destructive" onClick={confirmDelete}>
                Delete
              </DialogAction>
              <DialogAction kind="cancel" onClick={() => setDeleting(null)}>
                Cancel
              </DialogAction>
            </DialogActions>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
