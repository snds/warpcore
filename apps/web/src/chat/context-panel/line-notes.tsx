import { useEffect, useId, useRef, useState } from "react";
import { AdaptiveMenu, AdaptiveMenuItem, Button, Checkbox, ConfirmDialog, Icon, IconButton, InputGroup, InputGroupAddon, InputGroupTextarea, Label, StatusOrb } from "@unicron/ui";
import type { Comment } from "@warpcore/contracts/session-requests";
import { Face } from "./comments-list";
import type { Comments, Went } from "./comments-state";

/** Ready to type at the end, with the buttons under the field in view too. */
function begin(field: HTMLTextAreaElement) {
  field.focus({ preventScroll: true });
  field.setSelectionRange(field.value.length, field.value.length);
  field.parentElement?.scrollIntoView?.({ block: "nearest" });
}

/**
 * What someone says about a line, under it. Kept while the file is folded or the panel is put away. `toAgent`: it goes
 * into the chat, or stays a note. Null: there's nobody to send it to, or it's a note being reworded.
 */
export function CommentBox({ line, start, toAgent, onToAgent, onChange, onDone, onCancel }: { line: number; start: string; toAgent: boolean | null; onToAgent: (on: boolean) => void; onChange: (words: string) => void; onDone: (words: string) => Promise<boolean>; onCancel: () => void }) {
  const [words, setWords] = useState(start);
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const tick = useId();
  useEffect(() => void (field.current && begin(field.current)), []);
  const done = () => {
    if (!words.trim() || sending) return;
    setSending(true);
    void onDone(words.trim()).finally(() => setSending(false));
  };
  return (
    <InputGroup>
      <InputGroupTextarea
        ref={field}
        rows={2}
        aria-label={`Comment on line ${line}`}
        value={words}
        onChange={(event) => {
          setWords(event.target.value);
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          // Its own keys: Escape in here closes the box, not the panel.
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          } else if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            done();
          }
        }}
      />
      <InputGroupAddon align="block-end">
        {toAgent !== null && (
          <span className="flex items-center gap-2">
            <Checkbox id={tick} checked={toAgent} onCheckedChange={(on) => onToAgent(on === true)} />
            <Label htmlFor={tick}>Send to agent</Label>
          </span>
        )}
        <span className="ms-auto flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button size="sm" loading={sending} disabled={!words.trim()} onClick={done}>
            {toAgent ? "Send" : "Save note"}
          </Button>
        </span>
      </InputGroupAddon>
    </InputGroup>
  );
}

/** A line of the changes, changed by hand before they're sent. */
export function EditBox({ line, start, onChange, onSave, onCancel }: { line: number; start: string; onChange: (code: string) => void; onSave: (code: string) => Promise<boolean>; onCancel: () => void }) {
  const [code, setCode] = useState(start);
  const [saving, setSaving] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => void (field.current && begin(field.current)), []);
  const save = () => {
    if (saving) return;
    setSaving(true);
    void onSave(code).finally(() => setSaving(false));
  };
  return (
    <InputGroup>
      <InputGroupTextarea
        ref={field}
        rows={1}
        aria-label={`Line ${line}`}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        value={code}
        onChange={(event) => {
          setCode(event.target.value);
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          } else if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            save();
          }
        }}
      />
      <InputGroupAddon align="block-end">
        <span className="ms-auto flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button size="sm" loading={saving} onClick={save}>
            Save
          </Button>
        </span>
      </InputGroupAddon>
    </InputGroup>
  );
}

/** What was said about a line, and how it went. `changed`: the file did change after it. */
export type LineComment = Omit<Went, "newest"> & { comment: Comment; changed: boolean };

export function CommentCard({ on: { comment, answer, working, changed }, comments, onEdit, canSend }: { on: LineComment; comments: Comments; onEdit: () => void; canSend: boolean }) {
  const [deleting, setDeleting] = useState(false);
  const note = !comment.messageId;
  return (
    <div data-line-note={comment.id} className="flex flex-col gap-2 rounded-lg bg-surface-selected px-3 py-2 type-ui">
      <div className="flex items-start gap-2">
        <Face />
        <p className="min-w-0 flex-1 wrap-anywhere whitespace-pre-wrap">{comment.body}</p>
        {note && (
          <AdaptiveMenu title="Note" trigger={<IconButton icon="overflow-menu--horizontal" size="icon-sm" label="More for this note" />}>
            <AdaptiveMenuItem icon="edit" onSelect={onEdit}>
              Edit
            </AdaptiveMenuItem>
            <AdaptiveMenuItem icon="trash-can" onSelect={() => setDeleting(true)}>
              Delete
            </AdaptiveMenuItem>
          </AdaptiveMenu>
        )}
        <IconButton icon={comment.resolved ? "undo" : "checkmark--outline"} size="icon-sm" label={comment.resolved ? "Open again" : "Resolve"} onClick={() => void comments.change(comment.id, { resolved: !comment.resolved })} />
      </div>
      {answer && (
        <div className="flex items-start gap-2">
          <span className="flex size-6 shrink-0 items-center justify-center">
            <Icon name="bot" size="sm" label="Agent" />
          </span>
          <p className="line-clamp-3 min-w-0 flex-1 wrap-anywhere">{answer.content}</p>
        </div>
      )}
      {(working || changed) && (
        <p role="status" className="flex items-center gap-2 ps-8 type-caption text-text-secondary">
          <StatusOrb size="sm" tooltip={false} aria-hidden state={working ? "working" : "done"} />
          {working ? "Working on it" : "Changed"}
        </p>
      )}
      {note && (
        <p className="flex items-center gap-2 ps-8 type-caption text-text-secondary">
          Note
          {canSend && !comment.resolved && (
            <span className="ms-auto">
              <Button variant="ghost" size="sm" onClick={() => void comments.send([comment])}>
                Send to agent
              </Button>
            </span>
          )}
        </p>
      )}
      <ConfirmDialog open={deleting} onOpenChange={setDeleting} title="Delete this note?" confirmLabel="Delete" tone="destructive" onConfirm={() => comments.remove(comment.id).then(() => {})} />
    </div>
  );
}
