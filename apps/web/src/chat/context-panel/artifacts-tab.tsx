import { useCallback, useEffect, useMemo, useState, type MouseEvent } from "react";
import { Button, EmptyState, Icon, ListRow, Skeleton, type IconName } from "@unicron/ui";
import type { Doc, DocKind } from "@warpcore/contracts";
import { openBeside } from "../../shell/navigation";
import { metaLine, When } from "../../shell/when";
import { api, wordsFor } from "../api";
import { useConversation } from "../conversation-state";
import { docPath } from "../route";
import { pagesIn, type PageInView } from "./state";

const KINDS: Record<DocKind, { add: string; untitled: string; icon: IconName; word: string }> = {
  note: { add: "New note", untitled: "Untitled note", icon: "notebook", word: "Note" },
  canvas: { add: "New canvas", untitled: "Untitled canvas", icon: "document", word: "Canvas" },
};

/** A plain press opens it beside the chat; a press with a modifier keeps the link's own way (a new tab). */
function plainPress(open: () => void) {
  return (event: MouseEvent<HTMLElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    open();
  };
}

/** This chat's docs, read when the tab shows: null while on its way. */
function useDocs(sessionId: string) {
  const [read, setRead] = useState<{ docs: Doc[] | null; failed: boolean }>({ docs: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    api.docs(sessionId).then(
      (docs) => current && setRead({ docs, failed: false }),
      () => current && setRead((was) => ({ docs: was.docs, failed: true })),
    );
    return () => {
      current = false;
    };
  }, [sessionId, attempt]);
  const again = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...read, again };
}

/** Where a page can't open beside the chat, pressing it brings its reply into view. */
function showPage(page: PageInView, messageIds: string[]) {
  if (openBeside("page", page.at)) return;
  const at = messageIds.indexOf(page.messageId);
  const target = document.querySelectorAll<HTMLElement>('[role="group"][aria-label="Messages"] [data-slot="chat-message"]')[at];
  if (!target) return;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
}

/** What this chat made, newest first: its notes and canvases, and the pages its loaded replies hold. What its work changed is in Changes. */
export function ArtifactsTab({ sessionId, onLeave }: { sessionId: string; onLeave?: () => void }) {
  const { docs, failed, again } = useDocs(sessionId);
  const { messages } = useConversation();
  const [making, setMaking] = useState<DocKind | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const messageIds = useMemo(() => messages.map((m) => m.id), [messages]);
  const all = useMemo(
    () =>
      [...(docs ?? []).map((doc) => ({ at: doc.updatedAt, doc, page: null })), ...pagesIn(messages).map((page) => ({ at: page.createdAt, doc: null, page }))].sort((a, b) =>
        b.at.localeCompare(a.at),
      ),
    [docs, messages],
  );

  const make = async (kind: DocKind) => {
    if (making) return;
    setMaking(kind);
    setProblem(null);
    try {
      const doc = await api.createDoc(sessionId, KINDS[kind].untitled, kind);
      onLeave?.();
      openBeside(kind, doc.id);
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setMaking(null);
    }
  };

  if (docs === null && !failed)
    return (
      <div role="group" aria-busy="true" aria-label="Loading artifacts" className="flex flex-col gap-3">
        <Skeleton variant="row" />
        <Skeleton variant="row" />
      </div>
    );
  if (docs === null) return <EmptyState tone="critical" size="sm" title="Artifacts couldn't be loaded" actionLabel="Try again" onAction={again} />;

  return (
    <div data-tab="artifacts" className="flex flex-col gap-3 pt-1 pb-6">
      {failed && (
        <p role="alert" className="type-caption text-critical-text">
          These may be out of date.{" "}
          <Button variant="link" size="xs" onClick={again}>
            Try again
          </Button>
        </p>
      )}
      {all.length === 0 && <EmptyState size="sm" icon="document" title="Nothing made yet" />}
      {all.length > 0 && (
        <div role="list" aria-label="Artifacts" className="flex flex-col overflow-hidden rounded-lg rule-box">
          {all.map(({ doc, page }) =>
            doc ? (
              <ListRow
                key={doc.id}
                role="listitem"
                data-doc={doc.id}
                metaStyle="plain"
                leading={<Icon name={KINDS[doc.kind].icon} />}
                title={doc.title}
                meta={metaLine(KINDS[doc.kind].word, <When at={doc.updatedAt} />)}
                href={docPath(doc.id)}
                onClick={plainPress(() => {
                  onLeave?.();
                  openBeside(doc.kind, doc.id);
                })}
              />
            ) : (
              <ListRow
                key={page.at}
                role="listitem"
                data-page={page.at}
                metaStyle="plain"
                leading={<Icon name="code" />}
                title={page.title}
                meta={metaLine("Page", <When at={page.createdAt} />)}
                onClick={() => {
                  onLeave?.();
                  showPage(page, messageIds);
                }}
              />
            ),
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {(["note", "canvas"] as const).map((kind) => (
          <Button key={kind} variant="secondary" size="sm" loading={making === kind} onClick={() => void make(kind)}>
            <Icon name="add" data-icon="inline-start" />
            {KINDS[kind].add}
          </Button>
        ))}
      </div>
      {problem && (
        <p role="alert" className="type-caption text-critical-text">
          {problem}
        </p>
      )}
    </div>
  );
}
