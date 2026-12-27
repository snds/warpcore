import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import type { BrainItemKind, BrainLinksResponse, BrainNote, BrainNotesResponse, BrainProposal } from "@warpcore/contracts";
import { headingKey, noteLinks, noteName } from "@warpcore/contracts/note-links";
import { fixedName } from "@warpcore/contracts/note-rename";
import { ApiFailure, Offline } from "../chat/api";
import { useOnline } from "../chat/connection";
import { offlineNotes } from "./offline-notes";
import { notesApi } from "./notes-api";
import { notesPath, type Route } from "../chat/route";
import { meta } from "../shell/format";
import { navigate } from "../shell/navigation";
import { useUndoToast } from "../shell/toasts";
import { PageAction } from "../shell/page-action";
import { NoteField } from "./link-menu";
import { NoteText } from "./note-text";
import { renameChanges, RenameDiffs, RenameNote } from "./rename-note";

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
 * With no connection, the notes read here before still open, to read only (w7-02).
 */
export function NotesPage({ route }: { route: NotesRoute }) {
  const { phone } = useAppFrame();
  const undoToast = useUndoToast();
  const online = useOnline();
  const [read, setRead] = useState<BrainNotesResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(route.item);
  const [shown, setShown] = useState<Set<string>>(() => new Set());
  const [editing, setEditing] = useState<Editing | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // The project on screen, so an answer for the one before it is dropped.
  const project = useRef(route.project);
  const naming = useRef<Promise<string | null>>(Promise.resolve(null));

  const load = useCallback(async () => {
    const asked = route.project;
    try {
      const next = await notesApi.notes(asked);
      void naming.current.then((name) => offlineNotes.keepNotes(asked, next, name));
      if (project.current !== asked) return;
      setRead(next);
      setFailed(false);
    } catch (err) {
      if (err instanceof ApiFailure && (err.status === 403 || err.status === 404)) void offlineNotes.forgetNotes(asked);
      const kept = err instanceof Offline ? await offlineNotes.notes(asked) : undefined;
      if (project.current !== asked) return;
      if (kept) {
        setRead(kept.read);
        setName(kept.name);
      }
      setFailed(!kept);
    }
  }, [route.project]);

  useEffect(() => {
    project.current = route.project;
    setRead(null);
    setName(null);
  }, [route.project]);

  // Read again once the connection's back, so nothing kept outlives the server's answer. Losing it asks for nothing.
  const lastAsked = useRef<string | null>(null);
  useEffect(() => {
    const asked = route.project;
    if (!online && lastAsked.current === asked) return;
    lastAsked.current = asked;
    naming.current = asked === "me" ? Promise.resolve(null) : notesApi.project(asked).then((p) => p.name, () => null);
    void naming.current.then((name) => name && project.current === asked && setName(name));
    void load();
  }, [load, route.project, online]);

  // A link followed, or Back: the page stays, and the note it names opens.
  useEffect(() => {
    setOpenId(route.item);
    setEditing(null);
  }, [route.project, route.item, route.at]);

  const notes = read?.notes ?? [];
  const waiting = useMemo(() => (read?.proposals ?? []).filter((p) => p.state === "waiting"), [read]);
  const recent = useMemo(() => (read?.proposals ?? []).filter((p) => p.state === "applied").slice(0, RECENT), [read]);
  const open = notes.find((n) => n.itemId === openId) ?? null;
  const cited = open && route.item === open.itemId && route.lines ? citedLines(open.text, route.lines) : null;
  const title = route.project === "me" ? "Your workspace" : (name ?? "Project");

  /** Opens a note, or closes it. The address follows, so Back and a link to the note that was open both work. */
  const openNote = (id: string | null, how?: { replace: boolean }) => {
    setOpenId(id);
    navigate(notesPath(route.project, id ? { item: id } : undefined), how);
  };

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
      if (note) openNote(note.itemId, { replace: true });
      undoToast({ what: `${proposal.from ? "Renamed to" : "Changed"} ${proposal.path}`, undo: () => void undo(proposal) });
    });

  const renamed = (proposal: BrainProposal) => {
    setRenaming(false);
    undoToast({ what: `Renamed to ${proposal.path}`, undo: () => void undo(proposal) });
    void load();
  };

  const save = (draft: Editing) =>
    change(async () => {
      const { proposal, note } = await notesApi.propose({ project: route.project, path: draft.path.trim(), text: draft.text, apply: true });
      setEditing(null);
      if (note) openNote(note.itemId, { replace: true });
      undoToast({ what: `${draft.isNew ? "Added" : "Saved"} ${proposal.path}`, undo: () => void undo(proposal) });
    });

  const startNew = useCallback((path = "notes/") => {
    setOpenId(null);
    setEditing({ path, text: "", isNew: true });
  }, []);

  const head = (
    <AppFramePageHead
      bar
      size={phone ? "md" : "lg"}
      overline={meta(waiting.length > 0 && `${waiting.length} waiting`) || undefined}
      title={title}
      actions={online && <PageAction phone={phone} icon="add" label="New note" primary onClick={() => startNew()} />}
    />
  );

  if (read === null && failed) {
    return (
      <AppFrameColumn aria-label="Notes" list={!phone}>
        {head}
        <EmptyState tone="critical" title={FAILED} body="Check your connection and try again." actionLabel="Try again" onAction={() => void load()} />
      </AppFrameColumn>
    );
  }

  return (
    <AppFrameColumn aria-label="Notes" list={!phone}>
      {head}
      <div className="flex flex-col gap-6 pb-6">
        {(problem || (failed && read)) && (
          <AppFrameInset>
            <Banner tone="critical" size="compact" title={problem ?? FAILED} />
          </AppFrameInset>
        )}

        {editing && <Editor project={route.project} draft={editing} busy={busy} onChange={setEditing} onSave={() => void save(editing)} onCancel={() => setEditing(null)} />}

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
              <section aria-label="Needs you" className="flex flex-col gap-3">
                <SectionHeader title="Needs you" level={2} inset={phone} />
                <AppFrameInset>
                  <ul className="flex flex-col gap-4">
                    {waiting.map((proposal) => {
                      const seen = shown.has(proposal.id);
                      const toggle = () => setShown((now) => new Set(seen ? [...now].filter((id) => id !== proposal.id) : [...now, proposal.id]));
                      return (
                        <li key={proposal.id} data-proposal={proposal.id}>
                          <DiffBlock
                            path={proposal.path}
                            previousPath={proposal.from}
                            state={proposal.from ? "renamed" : proposal.before === null ? "added" : "modified"}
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
                                {online && (
                                  <Button size="sm" disabled={busy} onClick={() => void accept(proposal)}>
                                    Accept
                                  </Button>
                                )}
                              </>
                            }
                          />
                          {seen && proposal.also && proposal.also.length > 0 && (
                            <div className="pt-4">
                              <RenameDiffs changes={renameChanges(proposal).slice(1)} />
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </AppFrameInset>
              </section>
            )}

            {open && !editing && <OpenNote key={open.itemId} note={open} notes={notes} at={route.item === open.itemId ? (route.at ?? null) : null} onWrite={online ? startNew : null} cited={cited} lines={route.item === open.itemId ? route.lines : null} busy={busy} onEdit={online ? () => setEditing({ path: open.path, text: open.text, isNew: false }) : null} onRename={online && read.renames && !fixedName(open.path) ? () => setRenaming(true) : null} />}
            {open && renaming && <RenameNote key={`rename ${open.itemId}`} note={open} notes={notes} onOpenChange={setRenaming} onRenamed={renamed} />}

            {notes.length === 0 && !editing ? (
              <EmptyState
                title="No notes yet"
                body="What you and your agents keep about this work shows here."
                actionLabel={online ? "New note" : undefined}
                onAction={online ? () => startNew() : undefined}
              />
            ) : (
              notes.length > 0 && (
                <section aria-label="Notes" className="flex flex-col">
                  <SectionHeader title="Notes" level={2} inset={phone} />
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
                          openNote(note.itemId === openId ? null : note.itemId);
                        }}
                      />
                    ))}
                  </ul>
                </section>
              )
            )}

            {recent.length > 0 && (
              <section aria-label="Changed lately" className="flex flex-col">
                <SectionHeader title="Changed lately" level={2} inset={phone} />
                <ul aria-label="Changed lately">
                  {recent.map((proposal) => (
                    <ListRow
                      key={proposal.id}
                      render={<li />}
                      data-proposal={proposal.id}
                      title={proposal.path}
                      metaStyle="plain"
                      meta={proposal.from ? `Renamed from ${proposal.from}` : proposal.before === null ? "Added" : "Changed"}
                      action={
                        online && (
                          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void undo(proposal)}>
                            Undo
                          </Button>
                        )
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

/** The heading or marked block a link names, in a note as drawn. */
function placeIn(note: HTMLElement, at: string): HTMLElement | null {
  const all = (tags: string) => [...note.querySelectorAll<HTMLElement>(tags)];
  if (at.startsWith("^")) return all("p, li, td").reverse().find((el) => el.textContent?.trim().endsWith(at)) ?? null;
  return all("h1, h2, h3, h4, h5, h6").find((el) => headingKey(el.textContent ?? "") === headingKey(at)) ?? null;
}

type OpenNoteProps = {
  note: BrainNote;
  notes: BrainNote[];
  /** The place a link pointed to inside it. */
  at: string | null;
  cited: string | null;
  lines: { from: number; to: number } | null;
  busy: boolean;
  /** Null with no connection: the note can be read, not changed. */
  onEdit: (() => void) | null;
  /** Null when the notes can't be renamed here, or this one's name is fixed. */
  onRename: (() => void) | null;
  onWrite: ((path: string) => void) | null;
};

/** One note, read: the cited lines first when a citation opened it, then the whole note, then what links to it. */
function OpenNote({ note, notes, at, cited, lines, busy, onEdit, onRename, onWrite }: OpenNoteProps) {
  const { phone } = useAppFrame();
  const [links, setLinks] = useState<BrainLinksResponse | "failed" | null>(null);
  const [tries, setTries] = useState(0);
  const body = useRef<HTMLDivElement>(null);

  // Asked again whenever the notes are read again: a note added or changed elsewhere can move a link.
  useEffect(() => {
    let live = true;
    notesApi.links(note.itemId).then(
      (next) => live && setLinks(next),
      (err) => {
        if (!live) return;
        // The same rules the server uses, over the notes kept here.
        const here = err instanceof Offline ? noteLinks(notes) : null;
        setLinks(here ? { links: here.links(note), backlinks: here.backlinks(note) } : "failed");
      },
    );
    return () => {
      live = false;
    };
  }, [note, notes, tries]);

  useEffect(() => {
    if (at && body.current) placeIn(body.current, at)?.scrollIntoView?.({ block: "start" });
  }, [at]);

  const known = links && links !== "failed" ? links : null;
  return (
    <>
      <section aria-label={note.path} data-open={note.itemId} className="flex flex-col gap-3">
        <SectionHeader
          title={note.path}
          level={2}
          inset={phone}
          action={
            <span className="flex gap-2">
              {onRename && (
                <Button variant="secondary" size="sm" disabled={busy} onClick={onRename}>
                  Rename
                </Button>
              )}
              {onEdit && (
                <Button variant="secondary" size="sm" disabled={busy} onClick={onEdit}>
                  Edit
                </Button>
              )}
            </span>
          }
        />
        <AppFrameInset>
          <div ref={body} className="flex max-w-(--c-app-frame-reading) flex-col gap-4">
            {lines && (cited !== null ? <CodeBlock label={`Cited · lines ${lines.from}–${lines.to}`} code={cited} wrap /> : <Banner tone="warning" size="compact" title="Those lines aren't in this note any more." />)}
            {links === "failed" && (
              <Banner
                tone="warning"
                size="compact"
                title="Links couldn't be loaded."
                action={
                  <Button variant="secondary" size="sm" onClick={() => setTries((n) => n + 1)}>
                    Try again
                  </Button>
                }
              />
            )}
            <NoteText note={note} notes={notes} links={known?.links ?? null} onWrite={onWrite} />
          </div>
        </AppFrameInset>
      </section>
      {known && known.backlinks.length > 0 && (
        <section aria-label="Linked from" className="flex flex-col">
          <SectionHeader title="Linked from" level={2} inset={phone} />
          <ul aria-label="Linked from">
            {known.backlinks.map((from) => (
              <ListRow
                key={from.itemId}
                render={<li />}
                data-item={from.itemId}
                title={noteName(from.path)}
                metaStyle="plain"
                meta={from.text}
                onClick={() => navigate(notesPath(from.projectId ?? "me", { item: from.itemId }))}
              />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Editor({ project, draft, busy, onChange, onSave, onCancel }: { project: string; draft: Editing; busy: boolean; onChange: (next: Editing) => void; onSave: () => void; onCancel: () => void }) {
  const { phone } = useAppFrame();
  const named = /^[^./][^\\]*\.md$/.test(draft.path.trim());
  return (
    <section aria-label={draft.isNew ? "New note" : `Edit ${draft.path}`} className="flex flex-col gap-3">
      <SectionHeader title={draft.isNew ? "New note" : `Edit ${draft.path}`} level={2} inset={phone} />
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
          <NoteField project={project} autoFocus={!draft.isNew} value={draft.text} disabled={busy} onChange={(text) => onChange({ ...draft, text })} />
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
