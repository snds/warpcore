import { useState, type KeyboardEvent } from "react";
import { Button, Icon, TextField } from "@unicron/ui";
import { meta } from "../shell/format";

/**
 * The parts of a comment thread (Warpcore U-18), knowing nothing about the editor or where comments
 * are stored, so they can move to Unicron as they are (contract 5.1b #58, tracker item w3-04).
 */

export type ThreadComment = { id: string; author: string; at: Date; text: string };

const DAY = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const CLOCK = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** When a comment was written, as a meta line says it: its author, the day, the clock (`YOU // NOV 12 // 14:06`). */
export function commentMeta(comment: Pick<ThreadComment, "author" | "at">): string {
  return meta(comment.author, DAY.format(comment.at), CLOCK.format(comment.at));
}

/** Nothing to send yet: said in the box, once the person tries. */
const NOTHING = "Write something first.";

/**
 * A box to write a comment or a reply in, and its buttons. Enter makes a new line, as a phone's
 * keyboard offers nothing else for one; Cmd or Ctrl + Enter sends. Sending nothing says so in the
 * box rather than turning the button off, so the button never needs a line of its own to explain it.
 */
export function CommentBox({
  label,
  submit,
  value,
  onChange,
  onSubmit,
  onCancel,
  autoFocus,
}: {
  label: string;
  submit: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  autoFocus?: boolean;
}) {
  const [tried, setTried] = useState(false);
  const empty = value.trim().length === 0;
  const send = () => {
    if (empty) {
      setTried(true);
      return;
    }
    setTried(false);
    onSubmit();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      send();
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <TextField
        multiline
        minRows={2}
        maxRows={8}
        aria-label={label}
        placeholder={label}
        autoFocus={autoFocus}
        value={value}
        error={tried && empty ? NOTHING : undefined}
        onChange={(e) => {
          onChange(e.target.value);
          if (tried && e.target.value.trim()) setTried(false);
        }}
        onKeyDown={onKeyDown}
      />
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button variant="secondary" size="sm" onClick={send}>
          {submit}
        </Button>
      </div>
    </div>
  );
}

/** The text a thread is about, two lines at most, or the line that says it has gone. */
export function CommentQuote({ text }: { text: string | null }) {
  if (text === null) return <p className="type-caption text-muted-foreground">The text this was on is gone.</p>;
  return <blockquote className="line-clamp-2 border-l-2 border-line-rule pl-3 type-caption wrap-anywhere text-support-foreground">{text}</blockquote>;
}

/**
 * One comment (contract 5.1b #58, app-level): the meta line of its author and when, the text, and
 * a ghost button that deletes it, named for its author.
 */
export function Comment({ comment, onDelete }: { comment: ThreadComment; onDelete: () => void }) {
  return (
    <div data-part="comment" className="flex items-start gap-2">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="type-meta text-muted-foreground">
          <time dateTime={comment.at.toISOString()}>{commentMeta(comment)}</time>
        </p>
        <p className="type-body whitespace-pre-wrap wrap-anywhere text-foreground">{comment.text}</p>
      </div>
      <Button variant="ghost" size="icon-sm" aria-label={`Delete comment by ${comment.author}`} onClick={onDelete}>
        <Icon name="trash-can" />
      </Button>
    </div>
  );
}

/**
 * One thread: the way back to every comment, the quote, each comment, Resolve or Reopen, and a
 * reply box, which a resolved thread doesn't have.
 */
export function CommentThread({
  quote,
  comments,
  resolved,
  onBack,
  onReply,
  onResolve,
  onReopen,
  onDelete,
}: {
  quote: string | null;
  comments: ThreadComment[];
  resolved: boolean;
  onBack?: () => void;
  onReply: (text: string) => void;
  onResolve: () => void;
  onReopen: () => void;
  onDelete: (comment: ThreadComment) => void;
}) {
  const [reply, setReply] = useState("");
  return (
    <div data-part="comment-thread" className="flex flex-col gap-4">
      {onBack && (
        <div>
          <Button variant="ghost" size="sm" onClick={onBack}>
            <Icon name="arrow--left" />
            All comments
          </Button>
        </div>
      )}
      <CommentQuote text={quote} />
      <ol className="flex flex-col gap-4">
        {comments.map((comment) => (
          <li key={comment.id}>
            <Comment comment={comment} onDelete={() => onDelete(comment)} />
          </li>
        ))}
      </ol>
      <div>
        <Button variant="secondary" size="sm" onClick={resolved ? onReopen : onResolve}>
          {resolved ? "Reopen" : "Resolve"}
        </Button>
      </div>
      {!resolved && (
        <CommentBox
          label="Reply"
          submit="Reply"
          value={reply}
          onChange={setReply}
          onSubmit={() => {
            onReply(reply);
            setReply("");
          }}
        />
      )}
    </div>
  );
}
