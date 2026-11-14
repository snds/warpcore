import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Dialog, DialogAction, DialogActions, DialogContent, DialogDescription, DialogHeader, DialogTitle, Icon, Input, Item, ItemContent, ItemGroup, ItemMain, ItemTitle } from "@unicron/ui";
import type { Doc, DocKind } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { useConversationPanel } from "../chat/panel-state";
import { useViewer } from "../shell/status";
import type { DocHandle } from "./canvas-editor";

const CanvasEditor = lazy(() => import("./canvas-editor"));

export const DOC_WORDS: Record<DocKind, { one: string; title: string; heading: string; add: string; empty: string }> = {
  canvas: { one: "canvas", title: "Untitled canvas", heading: "Canvases", add: "New canvas", empty: "Shared work, for you and models to edit together." },
  note: { one: "note", title: "Untitled note", heading: "Notes", add: "New note", empty: "Yours, for keeping track. A model sees one only if you add it to a message." },
};
const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");

function isDark() {
  return document.documentElement.classList.contains("dark");
}

/**
 * One canvas or note, open: its title, its actions and the editor. It runs wherever it's put, in a
 * chat's panel or on a page of its own: the person's name for other devices' cursors comes from the
 * shell, and whoever holds it says where Back goes and where "Add to message" puts the text.
 *
 * The title's saved when you leave the field, so a half-typed one isn't sent on every key.
 */
export function OpenCanvas({
  doc,
  backLabel,
  onBack,
  onRenamed,
  onDeleted,
  onAddToMessage,
}: {
  doc: Doc;
  backLabel: string;
  onBack: () => void;
  onRenamed: (doc: Doc) => void;
  onDeleted: () => void;
  /** Puts a note's text in a message box, unsent. It answers with what to say about it, or null when the box is now on screen. */
  onAddToMessage: (text: string) => ReactNode;
}) {
  const viewer = useViewer();
  const handle = useRef<DocHandle | null>(null);
  const setHandle = useCallback((next: DocHandle | null) => {
    handle.current = next;
  }, []);
  const [added, setAdded] = useState<ReactNode>(null);
  const words = DOC_WORDS[doc.kind];
  const [title, setTitle] = useState(doc.title);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const saveTitle = () => {
    const trimmed = title.trim();
    if (!trimmed) {
      setTitle(doc.title);
      return;
    }
    if (trimmed === doc.title) return;
    api.renameDoc(doc.id, trimmed).then(onRenamed, (err: unknown) => {
      setProblem(wordsFor(err));
      setTitle(doc.title);
    });
  };

  // Into the box, not sent: you can see what a model's about to be given, and take some of it out.
  const addToMessage = async () => {
    const text = (await handle.current?.toMarkdown())?.trim();
    if (!text) {
      setProblem("This note is empty.");
      return;
    }
    setProblem(null);
    setAdded(onAddToMessage(text));
  };

  const remove = () => {
    api.deleteDoc(doc.id).then(onDeleted, (err: unknown) => {
      setProblem(wordsFor(err));
      setAsking(false);
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b p-2">
        <Button variant="ghost" size="icon" aria-label={backLabel} onClick={onBack}>
          <Icon name="arrow--left" />
        </Button>
        <div className="min-w-0 flex-1">
          <Input aria-label={`Title of this ${words.one}`} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} />
        </div>
        {doc.kind === "note" && (
          <Button variant="ghost" size="icon" aria-label="Add to message" onClick={() => void addToMessage()}>
            <Icon name="document--add" />
          </Button>
        )}
        <Button variant="ghost" size="icon" aria-label={`Delete ${words.one}`} onClick={() => setAsking(true)}>
          <Icon name="trash-can" />
        </Button>
      </div>
      {problem && (
        <p role="alert" className="shrink-0 px-3 py-1 text-sm text-destructive">
          {problem}
        </p>
      )}
      {added && (
        <p role="status" className="shrink-0 px-3 py-1 text-xs text-muted-foreground">
          {added}
        </p>
      )}
      <Suspense fallback={<p className="p-3 text-sm text-muted-foreground">Opening.</p>}>
        <CanvasEditor key={doc.id} docId={doc.id} viewer={viewer ?? "You"} dark={isDark()} comments={doc.kind === "canvas"} onHandle={setHandle} />
      </Suspense>
      {asking && (
        <Dialog open onOpenChange={(open) => !open && setAsking(false)}>
          <DialogContent showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>Delete this {words.one}?</DialogTitle>
              <DialogDescription>{doc.title} will be gone for good, on every device.</DialogDescription>
            </DialogHeader>
            <DialogActions>
              <DialogAction kind="destructive" onClick={remove}>
                Delete
              </DialogAction>
              <DialogAction kind="cancel" onClick={() => setAsking(false)}>
                Cancel
              </DialogAction>
            </DialogActions>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function Section({ kind, docs, disabled, onOpen, onCreate }: { kind: DocKind; docs: Doc[] | null; disabled: boolean; onOpen: (id: string) => void; onCreate: (kind: DocKind) => void }) {
  const words = DOC_WORDS[kind];
  const mine = docs?.filter((d) => d.kind === kind);
  return (
    <section aria-label={words.heading} className="flex shrink-0 flex-col gap-2 border-t p-3 first:border-t-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{words.heading}</h3>
        <Button variant="outline" size="sm" disabled={disabled} onClick={() => onCreate(kind)}>
          <Icon name="add" data-icon="inline-start" />
          {words.add}
        </Button>
      </div>
      {mine?.length ? (
        <ItemGroup>
          {mine.map((doc) => (
            <div key={doc.id}>
              <Item size="xs">
                <ItemMain onClick={() => onOpen(doc.id)}>
                  <div className="min-w-0 flex-1">
                    <ItemContent>
                      <ItemTitle>
                        <span className="line-clamp-1 wrap-anywhere">{doc.title}</span>
                      </ItemTitle>
                    </ItemContent>
                  </div>
                </ItemMain>
              </Item>
            </div>
          ))}
        </ItemGroup>
      ) : (
        docs && <p className="text-sm text-muted-foreground">{words.empty}</p>
      )}
    </section>
  );
}

/** This conversation's canvases and notes. Opening one takes over the panel, because a doc needs the room. */
export function Canvases({ sessionId }: { sessionId: string }) {
  const { docId, setDocId, placement, setOpen } = useConversationPanel();
  const { draft, setDraft } = useConversation();
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => {
    api.docs(sessionId).then(
      (list) => {
        setDocs(list);
        setProblem(null);
      },
      (err: unknown) => setProblem(wordsFor(err)),
    );
  }, [sessionId]);

  useEffect(() => {
    setDocs(null);
    load();
  }, [load]);

  const create = (kind: DocKind) => {
    setCreating(true);
    setProblem(null);
    api
      .createDoc(sessionId, DOC_WORDS[kind].title, kind)
      .then(
        (doc) => {
          setDocs((list) => [...(list ?? []), doc]);
          setDocId(doc.id);
        },
        (err: unknown) => setProblem(wordsFor(err)),
      )
      .finally(() => setCreating(false));
  };

  const open = docs?.find((d) => d.id === docId);
  if (open) {
    return (
      <OpenCanvas
        doc={open}
        backLabel="Back to this conversation's items"
        onBack={() => setDocId(null)}
        // Into the box, not sent. In a sheet the panel closes, so the box with the text in it is what shows.
        onAddToMessage={(text) => {
          setDraft(draft.trim() ? `${draft.trimEnd()}\n\n${text}` : text);
          if (placement !== "sheet") return "Added to your message. It isn't sent yet.";
          setOpen(false);
          return null;
        }}
        onRenamed={(doc) => setDocs((list) => list?.map((d) => (d.id === doc.id ? doc : d)) ?? null)}
        onDeleted={() => {
          setDocs((list) => list?.filter((d) => d.id !== open.id) ?? null);
          setDocId(null);
        }}
      />
    );
  }

  return (
    <>
      {problem && (
        <p role="alert" className="px-3 pt-3 text-sm text-destructive">
          {problem}
        </p>
      )}
      <Section kind="canvas" docs={docs} disabled={creating} onOpen={setDocId} onCreate={create} />
      <Section kind="note" docs={docs} disabled={creating} onOpen={setDocId} onCreate={create} />
    </>
  );
}
