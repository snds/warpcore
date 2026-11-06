import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Button, Dialog, DialogAction, DialogActions, DialogContent, DialogDescription, DialogHeader, DialogTitle, Icon, Input, Item, ItemContent, ItemGroup, ItemMain, ItemTitle } from "@unicron/ui";
import type { Doc } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { useConversationPanel } from "../shell/list-panel";

const CanvasEditor = lazy(() => import("./canvas-editor"));

const NEW_TITLE = "Untitled canvas";
const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");

function isDark() {
  return document.documentElement.classList.contains("dark");
}

/** The title's saved when you leave the field, so a half-typed one isn't sent on every key. */
function OpenCanvas({ doc, onBack, onRenamed, onDeleted }: { doc: Doc; onBack: () => void; onRenamed: (doc: Doc) => void; onDeleted: () => void }) {
  const { viewer } = useConversationPanel();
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
          <Input aria-label="Canvas title" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} />
        </div>
        <Button variant="ghost" size="icon" aria-label="Delete canvas" onClick={() => setAsking(true)}>
          <Icon name="delete" />
        </Button>
      </div>
      {problem && (
        <p role="alert" className="shrink-0 px-3 py-1 text-sm text-destructive">
          {problem}
        </p>
      )}
      <Suspense fallback={<p className="p-3 text-sm text-muted-foreground">Opening.</p>}>
        <CanvasEditor key={doc.id} docId={doc.id} viewer={viewer ?? "You"} dark={isDark()} />
      </Suspense>
      {asking && (
        <Dialog open onOpenChange={(open) => !open && setAsking(false)}>
          <DialogContent showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>Delete this canvas?</DialogTitle>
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

/** This conversation's canvases. Opening one takes over the panel, because a doc needs the room. */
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

  const create = () => {
    setCreating(true);
    setProblem(null);
    api
      .createDoc(sessionId, NEW_TITLE)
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
    <section aria-label="Canvases" className="flex shrink-0 flex-col gap-2 p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Canvases</h3>
        <Button variant="outline" size="sm" disabled={creating} onClick={create}>
          <Icon name="add" data-icon="inline-start" />
          New canvas
        </Button>
      </div>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      {docs?.length ? (
        <ItemGroup>
          {docs.map((doc) => (
            <div key={doc.id} role="listitem">
              <Item size="xs">
                <ItemMain onClick={() => setDocId(doc.id)}>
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
        docs && <p className="text-sm text-muted-foreground">Files, artifacts and notes will join these here.</p>
      )}
    </section>
  );
}
