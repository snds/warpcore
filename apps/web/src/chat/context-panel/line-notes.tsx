import { useEffect, useRef, useState } from "react";
import { Avatar, AvatarFallback, AvatarImage, Button, Icon, InputGroup, InputGroupAddon, InputGroupTextarea, StatusOrb } from "@unicron/ui";
import type { Message } from "@warpcore/contracts";
import { displayName, initialsOf, useProfile } from "../../shell/profile";
import { useViewer } from "../../shell/status";

/** Ready to type at the end, with the buttons under the field in view too. */
function begin(field: HTMLTextAreaElement) {
  field.focus({ preventScroll: true });
  field.setSelectionRange(field.value.length, field.value.length);
  field.parentElement?.scrollIntoView?.({ block: "nearest" });
}

/** What someone says about a line, under it. Kept while the file is folded or the panel is put away, and sent into the chat. */
export function ReplyBox({ line, start, onChange, onSend, onCancel }: { line: number; start: string; onChange: (words: string) => void; onSend: (words: string) => Promise<boolean>; onCancel: () => void }) {
  const [words, setWords] = useState(start);
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => void (field.current && begin(field.current)), []);
  const send = () => {
    if (!words.trim() || sending) return;
    setSending(true);
    void onSend(words.trim()).finally(() => setSending(false));
  };
  return (
    <InputGroup>
      <InputGroupTextarea
        ref={field}
        rows={2}
        aria-label={`Reply about line ${line}`}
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
            send();
          }
        }}
      />
      <InputGroupAddon align="block-end">
        <span className="type-caption text-text-secondary">Goes into chat</span>
        <span className="ms-auto flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button size="sm" loading={sending} disabled={!words.trim()} onClick={send}>
            Send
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
export type SentNote = { message: Message; answer: Message | null; working: boolean; changed: boolean };

export function SentCard({ note: { message, answer, working, changed } }: { note: SentNote }) {
  const profile = useProfile();
  const viewer = useViewer();
  const name = displayName(profile, viewer) ?? "You";
  return (
    <div data-line-note={message.id} className="flex flex-col gap-2 rounded-lg bg-surface-selected px-3 py-2 type-ui">
      <div className="flex items-start gap-2">
        <Avatar size="sm" aria-label={name} role="img">
          {profile?.image && <AvatarImage src={profile.image} alt="" />}
          <AvatarFallback>{initialsOf(name)}</AvatarFallback>
        </Avatar>
        <p className="min-w-0 flex-1 wrap-anywhere whitespace-pre-wrap">{message.content}</p>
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
    </div>
  );
}
