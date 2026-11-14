import { useCallback, useEffect, useState } from "react";
import { EmptyState } from "@unicron/ui";
import type { Doc } from "@warpcore/contracts";
import { OpenCanvas } from "../canvas/canvases";
import { api } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { readDraft, saveDraft } from "../chat/drafts";
import { DOCS_PATH, sessionPath } from "../chat/route";
import { goBack, navigate, useRoute } from "../shell/navigation";

type Found = { state: "looking" } | { state: "open"; doc: Doc } | { state: "gone" } | { state: "failed" };

/**
 * Finds a doc by its id. The server has no read for one doc, so this looks where docs are listed:
 * first in its chat's own docs, when the address says which chat (every link the app makes does),
 * then in the two lists Docs reads, canvases and notes. Only when both have been asked and neither
 * holds it is the doc gone. A read that failed is not an answer, so that says so instead.
 */
async function findDoc(docId: string, chat: string | null): Promise<Found> {
  let failed = false;
  if (chat) {
    const inChat = await api.docs(chat).catch(() => {
      failed = true;
      return [] as Doc[];
    });
    const doc = inChat.find((d) => d.id === docId);
    if (doc) return { state: "open", doc };
  }
  const lists = await Promise.all((["canvas", "note"] as const).map((kind) => api.library({ kind }).catch(() => null)));
  for (const list of lists) {
    const item = list?.find((d) => d.id === docId);
    if (item) return { state: "open", doc: { id: item.id, sessionId: item.sessionId, kind: item.kind, title: item.title, createdAt: item.createdAt, updatedAt: item.updatedAt } };
  }
  return failed || lists.some((list) => list === null) ? { state: "failed" } : { state: "gone" };
}

/**
 * A canvas or note, open to read and write: `/docs/<id>` as a `page`, or `beside` its chat. It is
 * today's open canvas (title, Add to message on a note, Delete, the live editor, comments on a
 * canvas), outside the chat's panel.
 */
export function DocReader({ docId, layout }: { docId: string; layout: "page" | "beside" }) {
  const route = useRoute();
  const { session, draft, setDraft } = useConversation();
  // The chat the address names: `/docs/<id>?chat=`, or the chat this stands beside.
  const chat = route.kind === "doc" ? route.chat : route.kind === "session" ? route.id : null;
  const [found, setFound] = useState<Found>({ state: "looking" });

  const look = useCallback(() => {
    let current = true;
    setFound({ state: "looking" });
    void findDoc(docId, chat).then((next) => {
      if (current) setFound(next);
    });
    return () => {
      current = false;
    };
  }, [chat, docId]);
  useEffect(() => look(), [look]);

  const leave = () => (layout === "page" ? goBack(DOCS_PATH) : goBack(chat ? sessionPath(chat) : "/"));

  if (found.state === "looking") return <p className="p-3 text-sm text-muted-foreground">Opening.</p>;
  if (found.state === "failed")
    return (
      <div className="p-3">
        <EmptyState tone="critical" overline="Docs" title="This doc couldn't be loaded." body="Check your connection and try again." actionLabel="Try again" onAction={look} />
      </div>
    );
  if (found.state === "gone")
    return (
      <div className="p-3">
        <EmptyState overline="Docs" title="That doc isn't here any more." body="It may have been deleted, on this device or another." actionLabel="All docs" onAction={() => navigate(DOCS_PATH, { replace: layout === "page" })} />
      </div>
    );

  const doc = found.doc;
  return (
    // A page of its own keeps to the reading column. Beside a chat it takes the room it is given.
    <div data-doc={doc.id} data-layout={layout} className={`flex h-full min-h-0 min-w-0 flex-1 flex-col ${layout === "page" ? "mx-auto w-full max-w-(--c-app-frame-reading)" : ""}`}>
      <OpenCanvas
        key={doc.id}
        doc={doc}
        backLabel={layout === "page" ? "Back to Docs" : "Back to the chat"}
        onBack={leave}
        onRenamed={(next) => setFound({ state: "open", doc: next })}
        onDeleted={() => (layout === "page" ? navigate(DOCS_PATH, { replace: true }) : leave())}
        // Into its chat's message box, unsent. That chat may not be the one on screen, or no chat may be:
        // the text then waits in that chat's draft, which is where its box starts from when it opens.
        onAddToMessage={(text) => {
          if (session?.id === doc.sessionId) {
            setDraft(draft.trim() ? `${draft.trimEnd()}\n\n${text}` : text);
            return "Added to your message. It isn't sent yet.";
          }
          const waiting = readDraft(doc.sessionId);
          saveDraft(doc.sessionId, waiting.trim() ? `${waiting.trimEnd()}\n\n${text}` : text);
          return (
            <>
              Added to your message in its chat. It isn't sent yet.{" "}
              <a href={sessionPath(doc.sessionId)} className="text-primary-text underline underline-offset-4">
                Open chat
              </a>
            </>
          );
        }}
      />
    </div>
  );
}
