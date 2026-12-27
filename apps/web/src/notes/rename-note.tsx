import { useId, useState } from "react";
import { AdaptiveDialog, Banner, Button, DiffBlock, TextField } from "@unicron/ui";
import { BrainError, type BrainNote, type BrainProposal } from "@warpcore/contracts";
import { renameNote } from "@warpcore/contracts/note-rename";
import { ApiFailure } from "../chat/api";
import { notesApi } from "./notes-api";
import { useFieldCheck } from "../layout/field-check";

/** What a rename does to other notes' links, in one line. */
const linkWords = (links: number) => (links === 0 ? "No links to change." : `${links} ${links === 1 ? "link follows" : "links follow"} it.`);

const REFUSED: Partial<Record<BrainError["code"], string>> = {
  taken: "Another note has that name.",
  bad_path: "A name ends in .md, with plain folder names.",
};

type Change = { path: string; previousPath?: string; diff: string };
/** Every note a rename touches: the moved one, then those whose links change. */
export const renameChanges = (p: Pick<BrainProposal, "path" | "from" | "diff" | "also">): Change[] => [{ path: p.path, previousPath: p.from, diff: p.diff }, ...(p.also ?? []).map((n) => ({ path: n.path, diff: n.diff }))];

/** Unchanged notes and long unchanged stretches say nothing: each change with the two lines around it. */
export function onlyChanges(diff: string, around = 2): string {
  const lines = diff.split("\n");
  const near = new Set<number>();
  lines.forEach((line, i) => {
    if (line.startsWith(" ") || line === "") return;
    for (let n = i - around; n <= i + around; n++) near.add(n);
  });
  return lines.filter((_, i) => near.has(i)).join("\n");
}

/** The notes a rename changes, each with its diff. A note that only moves has no lines to show. */
export function RenameDiffs({ changes }: { changes: Change[] }) {
  return (
    <div className="flex flex-col gap-4">
      {changes.map((c) => {
        const diff = onlyChanges(c.diff);
        return diff === "" ? (
          <p key={c.path} className="type-body break-words">
            {c.previousPath} → {c.path}
          </p>
        ) : (
          <DiffBlock key={c.path} path={c.path} previousPath={c.previousPath} state={c.previousPath ? "renamed" : "modified"} diff={diff} wrap wrapToggle={false} copy={false} />
        );
      })}
    </div>
  );
}

/**
 * Rename or move a note (T2.7): its new name, then what changes in every note it touches, then Accept. The preview is
 * worked out here, so closing it leaves nothing waiting. If the notes changed since, the server's plan is shown
 * instead of being made unseen.
 */
export function RenameNote({ note, notes, onOpenChange, onRenamed }: { note: BrainNote; notes: BrainNote[]; onOpenChange: (open: boolean) => void; onRenamed: (proposal: BrainProposal) => void }) {
  const formId = useId();
  const [path, setPath] = useState(note.path);
  const [seen, setSeen] = useState<{ changes: Change[]; links: number; proposal: BrainProposal | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const to = path.trim();
  const { asked, pass } = useFieldCheck(formId);
  const same = to === "" || to === note.path;

  const review = () => {
    if (!pass(!same)) return;
    try {
      const plan = renameNote(notes, note.itemId, to);
      const [own, ...also] = plan.notes;
      setSeen({ changes: renameChanges({ path: to, from: plan.from, diff: own!.diff, also }), links: plan.links, proposal: null });
      setProblem(null);
    } catch (err) {
      setProblem((err instanceof BrainError && REFUSED[err.code]) || "That name can't be used.");
    }
  };

  const accept = async () => {
    if (!seen || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const proposal = seen.proposal ?? (await notesApi.rename(note.itemId, to));
      const changes = renameChanges(proposal);
      if (JSON.stringify(changes) !== JSON.stringify(seen.changes)) {
        setSeen({ ...seen, changes, proposal });
        setProblem("A note changed since. Look again, then accept.");
        return;
      }
      await notesApi.apply(proposal.id);
      onRenamed(proposal);
    } catch (err) {
      setSeen({ ...seen, proposal: null });
      setProblem(err instanceof ApiFailure ? err.message : "That didn't go through. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdaptiveDialog
      open
      onOpenChange={(next) => !next && !busy && onOpenChange(false)}
      title="Rename or move"
      description={seen ? linkWords(seen.links) : "Links to it follow."}
      footer={
        seen ? (
          <>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => (setSeen(null), setProblem(null))}>
              Back
            </Button>
            <Button type="button" loading={busy} onClick={() => void accept()}>
              Accept
            </Button>
          </>
        ) : (
          <>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" form={formId}>
              See diff
            </Button>
          </>
        )
      }
    >
      {seen ? (
        <div className="flex flex-col gap-4">
          {problem && <Banner tone="warning" size="compact" title={problem} />}
          <RenameDiffs changes={seen.changes} />
        </div>
      ) : (
        <form
          id={formId}
          aria-label="Rename or move"
          onSubmit={(event) => {
            event.preventDefault();
            review();
          }}
        >
          <TextField label="Name" helper="Change the folder to move it" autoFocus spellCheck={false} maxLength={300} value={path} error={problem ?? (asked && same ? "Enter a new name." : undefined)} onChange={(event) => (setPath(event.target.value), setProblem(null))} />
        </form>
      )}
    </AdaptiveDialog>
  );
}
