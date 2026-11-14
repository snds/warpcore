import { useState, type KeyboardEvent } from "react";
import { Button, Icon, Textarea } from "@unicron/ui";

/**
 * A thread of comments, knowing nothing about the editor or where comments are stored, so it can move
 * to Unicron (w3-04) as it is.
 */

export type ThreadComment = { id: string; author: string; at: Date; text: string };

const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function CommentBox({ label, submit, value, onChange, onSubmit, onCancel, autoFocus }: { label: string; submit: string; value: string; onChange: (value: string) => void; onSubmit: () => void; onCancel?: () => void; autoFocus?: boolean }) {
  const ready = value.trim().length > 0;
  const onKeyDown = (e: KeyboardEvent) => {
    // Enter is a new line, as a phone's keyboard offers nothing else for one.
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && ready) {
      e.preventDefault();
      onSubmit();
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <Textarea aria-label={label} placeholder={label} rows={2} autoFocus={autoFocus} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} />
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button size="sm" disabled={!ready} onClick={onSubmit}>
          {submit}
        </Button>
      </div>
    </div>
  );
}

export function CommentQuote({ text }: { text: string | null }) {
  if (text === null) return <p className="text-xs text-muted-foreground">The text this was on is gone.</p>;
  return <blockquote className="line-clamp-2 border-l-2 pl-2 text-xs wrap-anywhere text-muted-foreground">{text}</blockquote>;
}

export function CommentThread({ quote, comments, resolved, onReply, onResolve, onReopen, onDelete }: { quote: string | null; comments: ThreadComment[]; resolved: boolean; onReply: (text: string) => void; onResolve: () => void; onReopen: () => void; onDelete: (comment: ThreadComment) => void }) {
  const [reply, setReply] = useState("");
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <CommentQuote text={quote} />
        </div>
        <Button variant="outline" size="sm" onClick={resolved ? onReopen : onResolve}>
          {resolved ? "Reopen" : "Resolve"}
        </Button>
      </div>
      <ol className="flex flex-col gap-3">
        {comments.map((comment) => (
          <li key={comment.id} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{comment.author}</span> · <time dateTime={comment.at.toISOString()}>{WHEN.format(comment.at)}</time>
              </p>
              <p className="text-sm whitespace-pre-wrap wrap-anywhere">{comment.text}</p>
            </div>
            <Button variant="ghost" size="icon" aria-label={`Delete comment by ${comment.author}`} onClick={() => onDelete(comment)}>
              <Icon name="trash-can" />
            </Button>
          </li>
        ))}
      </ol>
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
