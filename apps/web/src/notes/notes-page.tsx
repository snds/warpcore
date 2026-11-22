import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AppFrameColumn,
  AppFrameInset,
  AppFramePageHead,
  Banner,
  Button,
  CodeBlock,
  DiffBlock,
  EmptyState,
  FloatButton,
  ListRow,
  SectionHeader,
  Skeleton,
  TextField,
  useAppFrame,
} from "@unicron/ui";
import type { BrainItemKind, BrainNote, BrainNotesResponse, BrainProposal } from "@warpcore/contracts";
import { ApiFailure } from "../chat/api";
import { notesApi } from "./notes-api";
import type { Route } from "../chat/route";
import { StreamingText } from "../chat/streaming-text";
import { meta } from "../shell/format";
import { useUndoToast } from "../shell/toasts";

type NotesRoute = Extract<Route, { kind: "notes" }>;

/** What each kind of note is called on screen. */
export const KIND_LABEL: Record<BrainItemKind, string> = {
  note: "Note",
  memory: "Memory",
  decision: "Decision",
  rule: "Rule",
  skill: "Skill",
  baton: "Where it stands",
};

/** Changes already made that can still be undone: the newest few. */
const RECENT = 5;
const FAILED = "Notes couldn't be loaded.";

type Editing = { path: string; text: string; isNew: boolean };

/** The lines a citation points at, numbered as the note numbers them (from 1). */
export function citedLines(text: string, lines: { from: number; to: number }): string | null {
  const all = text.split("\n");
  if (lines.from > all.length) return null;
  return all.slice(lines.from - 1, Math.min(lines.to, all.length)).join("\n");
}

/**
 * What the project knows (T2.7): a project's notes, or the person's own workspace (`me`). Changes an agent proposed
 * wait at the top, each with its diff and Accept. A person's own edit is saved at once. Anything accepted or saved
 * can be undone, from the toast or from Changed lately. A citation's address opens its note at the cited lines.
 */
export function NotesPage({ route }: { route: NotesRoute }) {
  const { phone } = useAppFrame();
  const undoToast = useUndoToast();
  const [read, setRead] = useState<BrainNotesResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(route.item);
  const [shown, setShown] = useState<Set<string>>(() => new Set());
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(
    () =>
      notesApi.notes(route.project).then(
        (next) => {
          setRead(next);
          setFailed(false);
        },
        () => setFailed(true),
      ),
    [route.project],
  );

  useEffect(() => {
    setRead(null);
    setOpenId(route.item);
    void load();
    if (route.project === "me") setName(null);
    else notesApi.project(route.project).then((p) => setName(p.name), () => setName(null));
  }, [load, route.project, route.item]);

  const notes = read?.notes ?? [];
  const waiting = useMemo(() => (read?.proposals ?? []).filter((p) => p.state === "waiting"), [read]);
  const recent = useMemo(() => (read?.proposals ?? []).filter((p) => p.state === "applied").slice(0, RECENT), [read]);
  const open = notes.find((n) => n.itemId === openId) ?? null;
  const cited = open && route.item === open.itemId && route.lines ? citedLines(open.text, route.lines) : null;
  const title = route.project === "me" ? "Your workspace" : (name ?? "Project");

  /** Runs a change, then reads the notes again. A refusal is said in the banner, in the server's words. */
  const change = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (err) {
      setProblem(err instanceof ApiFailure ? err.message : "That didn't go through. Try again.");
    } finally {
      setBusy(false);
      await load();
    }
  };

  const undo = (proposal: BrainProposal) => change(async () => void (await notesApi.undo(proposal.id)));

  const accept = (proposal: BrainProposal) =>
    change(async () => {
      const note = await notesApi.apply(proposal.id);
      if (note) setOpenId(note.itemId);
      undoToast({ what: `Changed ${proposal.path}`, undo: () => void undo(proposal) });
    });

  const save = (draft: Editing) =>
    change(async () => {
      const { proposal, note } = await notesApi.propose({ project: route.project, path: draft.path.trim(), text: draft.text, apply: true });
      setEditing(null);
      if (note) setOpenId(note.itemId);
      undoToast({ what: `${draft.isNew ? "Added" : "Saved"} ${proposal.path}`, undo: () => void undo(proposal) });
    });

  const startNew = () => {
    setOpenId(null);
    setEditing({ path: "notes/", text: "", isNew: true });
  };

  const head = (
    <AppFramePageHead
      size={phone ? "md" : "lg"}
      overline={meta("Notes", read && `${notes.length} ${notes.length === 1 ? "note" : "notes"}`, waiting.length > 0 && `${waiting.length} waiting`)}
      title={title}
      actions={<FloatButton size="m" icon="add" label="New note" onClick={startNew} />}
    />
  );

  if (read === null && failed) {
    return (
      <AppFrameColumn aria-label="Notes">
        {head}
        <EmptyState tone="critical" overline="Notes" title={FAILED} body="Check your connection and try again." actionLabel="Try again" onAction={() => void load()} />
      </AppFrameColumn>
    );
  }

  return (
    <AppFrameColumn aria-label="Notes">
      {head}
      <div className="flex flex-col gap-6 pb-6">
        {(problem || (failed && read)) && (
          <AppFrameInset>
            <Banner tone="critical" size="compact" title={problem ?? FAILED} />
          </AppFrameInset>
        )}

        {editing && <Editor draft={editing} busy={busy} onChange={setEditing} onSave={() => void save(editing)} onCancel={() => setEditing(null)} />}

        {read === null ? (
          <AppFrameInset>
            <div className="flex flex-col" aria-busy aria-label="Loading notes">
              <Skeleton variant="row" />
              <Skeleton variant="row" />
              <Skeleton variant="row" />
            </div>
          </AppFrameInset>
        ) : (
          <>
            {waiting.length > 0 && (
              <section aria-label="Waiting on you" className="flex flex-col gap-3">
                <SectionHeader title="Waiting on you" count={waiting.length} level={2} inset={phone} />
                <AppFrameInset>
                  <ul className="flex flex-col gap-4">
                    {waiting.map((proposal) => {
                      const seen = shown.has(proposal.id);
                      const toggle = () => setShown((now) => new Set(seen ? [...now].filter((id) => id !== proposal.id) : [...now, proposal.id]));
                      return (
                        <li key={proposal.id} data-proposal={proposal.id}>
                          <DiffBlock
                            path={proposal.path}
                            state={proposal.before === null ? "added" : "modified"}
                            diff={proposal.diff}
                            foldable
                            open={seen}
                            onOpenChange={toggle}
                            lineNumbers
                            wrapToggle={false}
                            actions={
                              <>
                                <Button variant="secondary" size="sm" aria-expanded={seen} onClick={toggle}>
                                  {seen ? "Hide diff" : "See diff"}
                                </Button>
                                <Button size="sm" disabled={busy} onClick={() => void accept(proposal)}>
                                  Accept
                                </Button>
                              </>
                            }
                          />
                        </li>
                      );
                    })}
                  </ul>
                </AppFrameInset>
              </section>
            )}

            {open && <OpenNote note={open} cited={cited} lines={route.item === open.itemId ? route.lines : null} busy={busy} onEdit={() => setEditing({ path: open.path, text: open.text, isNew: false })} />}

            {notes.length === 0 && !editing ? (
              <EmptyState
                overline="Notes"
                title="No notes yet."
                body="What you and your agents keep about this work shows here."
                actionLabel="New note"
                onAction={startNew}
              />
            ) : (
              notes.length > 0 && (
                <section aria-label="Notes" className="flex flex-col">
                  <SectionHeader title="Notes" count={notes.length} level={2} inset={phone} />
                  <ul aria-label="Notes">
                    {notes.map((note) => (
                      <ListRow
                        key={note.itemId}
                        render={<li />}
                        data-item={note.itemId}
                        title={note.path}
                        metaStyle="plain"
                        meta={meta(KIND_LABEL[note.kind], `version ${note.version}`)}
                        selected={note.itemId === openId}
                        onClick={() => {
                          setEditing(null);
                          setOpenId(note.itemId === openId ? null : note.itemId);
                        }}
                      />
                    ))}
                  </ul>
                </section>
              )
            )}

            {recent.length > 0 && (
              <section aria-label="Changed lately" className="flex flex-col">
                <SectionHeader title="Changed lately" count={recent.length} level={2} inset={phone} />
                <ul aria-label="Changed lately">
                  {recent.map((proposal) => (
                    <ListRow
                      key={proposal.id}
                      render={<li />}
                      data-proposal={proposal.id}
                      title={proposal.path}
                      metaStyle="plain"
                      meta={proposal.before === null ? "Added" : "Changed"}
                      action={
                        <Button variant="secondary" size="sm" disabled={busy} onClick={() => void undo(proposal)}>
                          Undo
                        </Button>
                      }
                    />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </AppFrameColumn>
  );
}

/** One note, read: the cited lines first when a citation opened it, then the whole note. */
function OpenNote({ note, cited, lines, busy, onEdit }: { note: BrainNote; cited: string | null; lines: { from: number; to: number } | null; busy: boolean; onEdit: () => void }) {
  return (
    <section aria-label={note.path} data-open={note.itemId} className="flex flex-col gap-3">
      <SectionHeader
        title={note.path}
        level={2}
        inset
        action={
          <Button variant="secondary" size="sm" disabled={busy} onClick={onEdit}>
            Edit
          </Button>
        }
      />
      <AppFrameInset>
        <div className="flex max-w-(--c-app-frame-reading) flex-col gap-4">
          {lines && (cited !== null ? <CodeBlock label={`Cited // lines ${lines.from}–${lines.to}`} code={cited} wrap /> : <Banner tone="warning" size="compact" title="Those lines aren't in this note any more." />)}
          <StreamingText text={note.text} />
        </div>
      </AppFrameInset>
    </section>
  );
}

function Editor({ draft, busy, onChange, onSave, onCancel }: { draft: Editing; busy: boolean; onChange: (next: Editing) => void; onSave: () => void; onCancel: () => void }) {
  const named = /^[^./][^\\]*\.md$/.test(draft.path.trim());
  return (
    <section aria-label={draft.isNew ? "New note" : `Edit ${draft.path}`} className="flex flex-col gap-3">
      <SectionHeader title={draft.isNew ? "New note" : `Edit ${draft.path}`} level={2} inset />
      <AppFrameInset>
        <form
          className="flex max-w-(--c-app-frame-reading) flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (named) onSave();
          }}
        >
          {draft.isNew && (
            <TextField
              label="Name"
              helper="A path ending in .md, like notes/plan.md"
              autoFocus
              value={draft.path}
              maxLength={300}
              invalid={draft.path.length > 0 && !named}
              disabled={busy}
              onChange={(event) => onChange({ ...draft, path: event.target.value })}
            />
          )}
          <TextField
            label="Text"
            multiline
            minRows={8}
            autoFocus={!draft.isNew}
            value={draft.text}
            disabled={busy}
            onChange={(event) => onChange({ ...draft, text: event.target.value })}
          />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" loading={busy} disabled={!named}>
              Save
            </Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </form>
      </AppFrameInset>
    </section>
  );
}
