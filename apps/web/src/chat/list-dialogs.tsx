import { useEffect, useState, type FormEvent } from "react";
import { Button, Dialog, DialogAction, DialogActions, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input } from "@unicron/ui";
import type { Session, UpdateSessionRequest } from "@warpcore/contracts";
import { api, ApiFailure } from "./api";
import { UNTITLED } from "./title";

const words = (err: unknown) => (err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");

/** Keeps a dialog open when what it asked for didn't work, and says why inside it. */
function useAttempt(onDone: () => void) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      onDone();
    } catch (err) {
      setProblem(words(err));
    } finally {
      setBusy(false);
    }
  };
  return { problem, busy, attempt };
}

const Problem = ({ text }: { text: string | null }) =>
  text ? (
    <p role="alert" className="text-sm text-destructive">
      {text}
    </p>
  ) : null;

type DialogProps = { session: Session; onClose: () => void; onChange: (id: string, change: UpdateSessionRequest) => Promise<void> };

export function RenameDialog({ session, onClose, onChange }: DialogProps) {
  const [title, setTitle] = useState(session.title ?? "");
  const { problem, busy, attempt } = useAttempt(onClose);
  const trimmed = title.trim();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (trimmed) void attempt(() => onChange(session.id, { title: trimmed }));
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false}>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Rename conversation</DialogTitle>
          </DialogHeader>
          <Input aria-label="Name" autoFocus maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
          <Problem text={problem} />
          <DialogActions>
            <DialogAction kind="cancel" type="button" onClick={onClose}>
              Cancel
            </DialogAction>
            <DialogAction type="submit" disabled={!trimmed || busy}>
              Save
            </DialogAction>
          </DialogActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ProjectDialog({ session, projects, onClose, onChange }: DialogProps & { projects: string[] }) {
  const [project, setProject] = useState(session.projectTag ?? "");
  const { problem, busy, attempt } = useAttempt(onClose);
  const trimmed = project.trim();
  const others = projects.filter((p) => p !== trimmed);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void attempt(() => onChange(session.id, { projectTag: trimmed || null }));
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false}>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Project</DialogTitle>
            <DialogDescription>Type a new one, or leave it empty for none.</DialogDescription>
          </DialogHeader>
          <Input aria-label="Project" autoFocus maxLength={100} value={project} onChange={(e) => setProject(e.target.value)} />
          {others.length > 0 && (
            <div role="group" aria-label="Your projects" className="flex flex-wrap gap-1">
              {others.map((name) => (
                <Button key={name} type="button" variant="outline" size="sm" onClick={() => setProject(name)}>
                  {name}
                </Button>
              ))}
            </div>
          )}
          <Problem text={problem} />
          <DialogActions>
            <DialogAction kind="cancel" type="button" onClick={onClose}>
              Cancel
            </DialogAction>
            <DialogAction type="submit" disabled={busy}>
              Save
            </DialogAction>
          </DialogActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteDialog({ session, onClose, onDelete }: { session: Session; onClose: () => void; onDelete: (id: string) => Promise<void> }) {
  const { problem, busy, attempt } = useAttempt(onClose);
  const [made, setMade] = useState({ canvases: 0, notes: 0 });
  useEffect(() => {
    api.docs(session.id).then((docs) => setMade({ canvases: docs.filter((d) => d.kind === "canvas").length, notes: docs.filter((d) => d.kind === "note").length }), () => {});
  }, [session.id]);
  const things = [made.canvases === 1 ? "its canvas" : made.canvases > 1 && `its ${made.canvases} canvases`, made.notes === 1 ? "its note" : made.notes > 1 && `its ${made.notes} notes`].filter(Boolean);
  const going = things.length ? `all its messages, and ${things.join(" and ")},` : "all its messages";
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Delete this conversation?</DialogTitle>
          <DialogDescription>
            {session.title ?? UNTITLED} and {going} will be gone for good. To keep it out of the way without losing it, archive it instead.
          </DialogDescription>
        </DialogHeader>
        <Problem text={problem} />
        <DialogActions>
          <DialogAction kind="destructive" disabled={busy} onClick={() => void attempt(() => onDelete(session.id))}>
            Delete
          </DialogAction>
          <DialogAction kind="cancel" onClick={onClose}>
            Cancel
          </DialogAction>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
}
