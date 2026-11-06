import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Button, Dialog, DialogAction, DialogActions, DialogContent, DialogDescription, DialogHeader, DialogTitle, Icon, Input, Item, ItemContent, ItemGroup, ItemMain, ItemTitle } from "@unicron/ui";
import type { Doc, DocKind } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { useConversationPanel } from "../shell/list-panel";
import type { DocHandle } from "./canvas-editor";

const CanvasEditor = lazy(() => import("./canvas-editor"));

const WORDS: Record<DocKind, { one: string; title: string; heading: string; add: string; empty: string }> = {
  canvas: { one: "canvas", title: "Untitled canvas", heading: "Canvases", add: "New canvas", empty: "Shared work, for you and models to edit together." },
  note: { one: "note", title: "Untitled note", heading: "Notes", add: "New note", empty: "Yours, for keeping track. A model sees one only if you add it to a message." },
};
const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");

function isDark() {
  return document.documentElement.classList.contains("dark");
}

/** The title's saved when you leave the field, so a half-typed one isn't sent on every key. */
function OpenCanvas({ doc, onBack, onRenamed, onDeleted }: { doc: Doc; onBack: () => void; onRenamed: (doc: Doc) => void; onDeleted: () => void }) {
  const { viewer, placement, setOpen } = useConversationPanel();
  const { draft, setDraft } = useConversation();
  const handle = useRef<DocHandle | null>(null);
  const setHandle = useCallback((next: DocHandle | null) => {
    handle.current = next;
  }, []);
  const [added, setAdded] = useState(false);
  const words = WORDS[doc.kind];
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
    setDraft(draft.trim() ? `${draft.trimEnd()}\n\n${text}` : text);
    if (placement === "sheet") setOpen(false);
    else setAdded(true);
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
        <Button variant="ghost" size="icon" aria-label="Back to this conversation's items" onClick={onBack}>
          <Icon name="arrow_back" />
        </Button>
        <div className="min-w-0 flex-1">
          <Input aria-label={`Title of this ${words.one}`} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} />
        </div>
        {doc.kind === "note" && (
          <Button variant="ghost" size="icon" aria-label="Add to message" onClick={() => void addToMessage()}>
            <Icon name="post_add" />
          </Button>
        )}
        <Button variant="ghost" size="icon" aria-label={`Delete ${words.one}`} onClick={() => setAsking(true)}>
          <Icon name="delete" />
        </Button>
      </div>
      {problem && (
        <p role="alert" className="shrink-0 px-3 py-1 text-sm text-destructive">
          {problem}
        </p>
      )}
      {added && (
        <p role="status" className="shrink-0 px-3 py-1 text-xs text-muted-foreground">
          Added to your message. It isn't sent yet.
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
  const words = WORDS[kind];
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
            <div key={doc.id} role="listitem">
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
  const { docId, setDocId } = useConversationPanel();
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
      .createDoc(sessionId, WORDS[kind].title, kind)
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
        onBack={() => setDocId(null)}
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
