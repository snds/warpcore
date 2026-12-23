import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AdaptiveDialog, Banner, Button, ConfirmDialog, FilterChip, FilterChipGroup, TextField } from "@unicron/ui";
import type { Session, UpdateSessionRequest } from "@warpcore/contracts";
import { api, wordsFor } from "./api";
import { UNTITLED_CHAT } from "./title";
import { useFieldCheck, NAME_NEEDED } from "../layout/field-check";

/** Keeps a layer open when what it asked for didn't work, and says why inside it. */
export function useAttempt(onDone: () => void) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      onDone();
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };
  return { problem, busy, attempt };
}

type DialogProps = { session: Session; onClose: () => void; onChange: (id: string, change: UpdateSessionRequest) => Promise<void> };

/**
 * A one-field form at question size (Warpcore 4.0): Cancel discards, Save is the one primary. Closed any
 * other way (Escape, a press outside, Back) with the text changed, it asks "Discard changes?" first.
 */
export function OneFieldLayer({
  title,
  description,
  changed,
  busy,
  problem,
  missing = false,
  saveLabel = "Save",
  onSave,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  changed: boolean;
  busy: boolean;
  problem: string | null;
  /** The field is empty and has to be filled in: Save marks it instead of saving. */
  missing?: boolean;
  /** The primary's words. Default "Save". */
  saveLabel?: string;
  onSave: () => void;
  onClose: () => void;
  /** The fields. `asked` is whether Save was pressed while something was missing: the field shows its error. */
  children: (asked: boolean) => ReactNode;
}) {
  const formId = useId();
  const { asked, pass } = useFieldCheck(formId);
  const [asking, setAsking] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy && pass(!missing)) onSave();
  };
  return (
    <>
      <AdaptiveDialog
        open
        size="question"
        title={title}
        description={description}
        onOpenChange={(open) => {
          if (open || busy) return;
          if (changed) setAsking(true);
          else onClose();
        }}
        footer={
          <>
            <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form={formId} loading={busy}>
              {saveLabel}
            </Button>
          </>
        }
      >
        <form id={formId} className="flex flex-col gap-4" onSubmit={submit}>
          {children(asked)}
          {problem && <Banner tone="critical" size="compact" body={problem} />}
        </form>
      </AdaptiveDialog>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Discard changes?"
        description="What you typed here will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        tone="destructive"
        onConfirm={onClose}
      />
    </>
  );
}

/** Rename (Warpcore U-06): the name filled in and selected, 200 characters at most. Saving it empty says so on the field. */
export function RenameDialog({ session, onClose, onChange }: DialogProps) {
  const was = session.title ?? "";
  const [title, setTitle] = useState(was);
  const { problem, busy, attempt } = useAttempt(onClose);
  const field = useRef<HTMLInputElement>(null);
  const trimmed = title.trim();
  // Filled in and selected, so typing replaces it.
  useEffect(() => {
    const timer = setTimeout(() => field.current?.select(), 0);
    return () => clearTimeout(timer);
  }, []);
  return (
    <OneFieldLayer
      title="Rename chat"
      changed={title !== was}
      busy={busy}
      problem={problem}
      missing={!trimmed}
      onSave={() => void attempt(() => onChange(session.id, { title: trimmed }))}
      onClose={onClose}
    >
      {(asked) => <TextField ref={field} label="Name" autoFocus maxLength={200} disabled={busy} value={title} error={asked && !trimmed ? NAME_NEEDED : undefined} onChange={(e) => setTitle(e.target.value)} />}
    </OneFieldLayer>
  );
}

/**
 * Project (Warpcore U-06): a helper, the field, and the person's four most recent other projects as
 * single-choice chips; picking one fills the field. `projects` comes newest first.
 */
export function ProjectDialog({ session, projects, onClose, onChange }: DialogProps & { projects: string[] }) {
  const was = session.projectTag ?? "";
  const [project, setProject] = useState(was);
  const { problem, busy, attempt } = useAttempt(onClose);
  const trimmed = project.trim();
  // The chips stay put while typing: the four the dialog opened with, other than this chat's own.
  const [offered] = useState(() => projects.filter((p) => p !== was).slice(0, 4));
  return (
    <OneFieldLayer
      title="Project"
      description="Type a new one, or leave it empty for none."
      changed={project !== was}
      busy={busy}
      problem={problem}
      onSave={() => void attempt(() => onChange(session.id, { projectTag: trimmed || null }))}
      onClose={onClose}
    >
      {() => (
        <>
      <TextField label="Project" autoFocus maxLength={100} disabled={busy} value={project} onChange={(e) => setProject(e.target.value)} />
      {offered.length > 0 && (
        <FilterChipGroup type="single" label="Your projects" value={offered.includes(trimmed) ? trimmed : null} onValueChange={(name) => setProject(name)}>
          {offered.map((name) => (
            <FilterChip key={name} value={name} disabled={busy}>
              {name}
            </FilterChip>
          ))}
        </FilterChipGroup>
      )}
        </>
      )}
    </OneFieldLayer>
  );
}

/** "2 canvases and 1 note", from what the chat made. */
export function madeWords(made: { canvases: number; notes: number }): string | null {
  const parts = [made.canvases === 1 ? "1 canvas" : made.canvases > 1 && `${made.canvases} canvases`, made.notes === 1 ? "1 note" : made.notes > 1 && `${made.notes} notes`].filter(Boolean);
  return parts.length ? parts.join(" and ") : null;
}

/**
 * Delete (Warpcore U-06): asks once, naming everything that goes, with the docs the chat made counted
 * from its own list. Focus starts on Cancel. A failed delete stays open and says why.
 */
export function DeleteQuestion({ session, onClose, onDelete }: { session: Session; onClose: () => void; onDelete: (id: string) => Promise<void> }) {
  const [made, setMade] = useState({ canvases: 0, notes: 0 });
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    api.docs(session.id).then((docs) => setMade({ canvases: docs.filter((d) => d.kind === "canvas").length, notes: docs.filter((d) => d.kind === "note").length }), () => {});
  }, [session.id]);
  const name = session.title ?? UNTITLED_CHAT;
  const docs = madeWords(made);
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Delete this chat?"
      description={`${docs ? `${name}, all its messages, and its ${docs}` : `${name} and all its messages`} will be gone for good. Archive keeps it out of the way instead.`}
      confirmLabel="Delete"
      confirmIcon="trash-can"
      tone="destructive"
      error={problem}
      onConfirm={async () => {
        setProblem(null);
        try {
          await onDelete(session.id);
        } catch (err) {
          setProblem(wordsFor(err));
          throw err;
        }
      }}
    />
  );
}

/** Search (F5's `chat-actions.tsx`) knows it by its old name. */
export { DeleteQuestion as DeleteDialog };
