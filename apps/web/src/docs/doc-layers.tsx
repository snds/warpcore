import { useId, useState } from "react";
import { AdaptiveDialog, Button, ConfirmDialog, TextField } from "@unicron/ui";
import type { Doc, DocKind } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";

/**
 * The doc reader's layers (Warpcore U-17 "Layers"): Rename, a question-size form, and Delete, a
 * ConfirmDialog. Both say a failure in the server's words and stay open for another go.
 */

const WORD: Record<DocKind, string> = { canvas: "canvas", note: "note" };
const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");

/** A doc made here, this session, to open ready to type in (U-16): New doc marks it, and the reader takes the mark. */
const fresh = new Set<string>();
export const markFresh = (docId: string) => void fresh.add(docId);
export function takeFresh(docId: string): boolean {
  return fresh.delete(docId);
}

/**
 * Rename canvas or Rename note: one field, "Name", filled in and selected. Save is off while it's
 * empty, and says why. Cancel drops the change; closing any other way with a changed name asks
 * "Discard changes?" first (4.0).
 */
export function RenameDocLayer({ doc, open, onOpenChange, onRenamed }: { doc: Doc; open: boolean; onOpenChange: (open: boolean) => void; onRenamed: (doc: Doc) => void }) {
  const formId = useId();
  const [name, setName] = useState(doc.title);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const trimmed = name.trim();
  const changed = name !== doc.title;

  const close = () => {
    setName(doc.title);
    setProblem(null);
    onOpenChange(false);
  };
  const save = async () => {
    if (!trimmed || busy) return;
    if (trimmed === doc.title) return close();
    setBusy(true);
    setProblem(null);
    try {
      const next = await api.renameDoc(doc.id, trimmed);
      onRenamed(next);
      onOpenChange(false);
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <AdaptiveDialog
        open={open}
        onOpenChange={(next) => {
          if (next) {
            setName(doc.title);
            setProblem(null);
            onOpenChange(true);
          } else if (changed && !busy) setDiscarding(true);
          else close();
        }}
        size="question"
        title={`Rename ${WORD[doc.kind]}`}
        footer={
          <>
            <Button type="button" variant="secondary" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" form={formId} loading={busy} disabled={!trimmed} disabledReason={trimmed ? undefined : "A name is needed."}>
              Save
            </Button>
          </>
        }
      >
        <form
          id={formId}
          aria-label={`Rename ${WORD[doc.kind]}`}
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <TextField label="Name" autoFocus maxLength={200} value={name} disabled={busy} error={problem ?? undefined} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setName(e.target.value)} />
        </form>
      </AdaptiveDialog>
      <ConfirmDialog
        open={discarding}
        onOpenChange={setDiscarding}
        title="Discard changes?"
        description="The new name isn't saved."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        tone="destructive"
        onConfirm={() => {
          setDiscarding(false);
          close();
        }}
      />
    </>
  );
}

/** Delete this canvas? or note: gone for good, on every device. Focus starts on Cancel; a failed yes says why and stays. */
export function DeleteDocLayer({ doc, open, onOpenChange, onDeleted }: { doc: Doc; open: boolean; onOpenChange: (open: boolean) => void; onDeleted: () => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        if (next) setProblem(null);
        onOpenChange(next);
      }}
      title={`Delete this ${WORD[doc.kind]}?`}
      description={`${doc.title} will be gone for good, on every device.`}
      confirmLabel="Delete"
      tone="destructive"
      error={problem ?? undefined}
      onConfirm={() =>
        api.deleteDoc(doc.id).then(onDeleted, (err: unknown) => {
          setProblem(wordsFor(err));
          throw err;
        })
      }
    />
  );
}
