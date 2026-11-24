import { useCallback, useEffect, useMemo, useState, type MouseEvent } from "react";
import { ArtifactCard, Button, EmptyState, SectionHeader, Skeleton } from "@unicron/ui";
import type { Doc, DocKind, TaskView } from "@warpcore/contracts";
import { count, meta, counted } from "../../shell/format";
import { openBeside } from "../../shell/navigation";
import { metaLine, When } from "../../shell/when";
import { api, ApiFailure } from "../api";
import { useConversation } from "../conversation-state";
import { docPath, taskReviewPath } from "../route";
import { useChatTasks, useTaskDiffs } from "./data";
import { diffStats, hasDiff, pagesIn, type PageInView } from "./state";

/** What a failed action says when the server said nothing (convention 4.0). */
const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");

const KINDS: Record<DocKind, { section: string; add: string; untitled: string; icon: "document" | "notebook"; word: string }> = {
  canvas: { section: "Canvases", add: "New canvas", untitled: "Untitled canvas", icon: "document", word: "Canvas" },
  note: { section: "Notes", add: "New note", untitled: "Untitled note", icon: "notebook", word: "Note" },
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

/** `Diff · 06 files · +212 −48` once its diff is here; `Diff · …` until then. */
function diffMeta(task: TaskView, diff: string | null | undefined) {
  if (diff === undefined) return meta("Diff", "…");
  if (diff === null) {
    // Unread: what the proposal says, if anything.
    const files = task.waiting?.kind === "proposal" ? task.waiting.files.length : null;
    return meta("Diff", files !== null && `${counted(files, "file")}`);
  }
  const stats = diffStats(diff);
  return meta("Diff", `${counted(stats.files, "file")}`, `+${stats.added} −${stats.removed}`);
}

/**
 * A page stays the block it is inside its reply until the pane beside the chat exists (B5): pressing
 * its card brings that reply into view.
 */
function showPage(page: PageInView, messageIds: string[]) {
  if (openBeside("page", page.at)) return;
  const at = messageIds.indexOf(page.messageId);
  const shown = document.querySelectorAll<HTMLElement>('[role="group"][aria-label="Messages"] [data-slot="chat-message"]');
  const target = shown[at];
  if (!target) return;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
}

/**
 * The context panel's Artifacts tab (Warpcore U-09, chat workspace 02): what this chat made, as
 * Artifact Cards. Canvases and notes (with New canvas and New note, which make one in this chat at
 * once and open it), the diffs of its tasks, and the pages its loaded replies hold. No version text:
 * nothing stores versions. A card opens beside the chat (until that pane exists, at its own address).
 */
export function ArtifactsTab({ sessionId, onLeave }: { sessionId: string; onLeave?: () => void }) {
  const { docs, failed, again } = useDocs(sessionId);
  const { tasks } = useChatTasks();
  const { messages } = useConversation();
  const withDiff = useMemo(() => (tasks ?? []).filter(hasDiff).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [tasks]);
  const diffs = useTaskDiffs(withDiff, true);
  const pages = useMemo(() => pagesIn(messages), [messages]);
  const messageIds = useMemo(() => messages.map((m) => m.id), [messages]);
  const [making, setMaking] = useState<DocKind | null>(null);
  const [problem, setProblem] = useState<{ kind: DocKind; words: string } | null>(null);

  const make = async (kind: DocKind) => {
    if (making) return;
    setMaking(kind);
    setProblem(null);
    try {
      const doc = await api.createDoc(sessionId, KINDS[kind].untitled, kind);
      onLeave?.();
      openBeside(kind, doc.id);
    } catch (err) {
      setProblem({ kind, words: wordsFor(err) });
    } finally {
      setMaking(null);
    }
  };

  const newButton = (kind: DocKind, variant: "ghost" | "secondary" = "ghost") => (
    <Button variant={variant} size={variant === "ghost" ? "sm" : "default"} loading={making === kind} onClick={() => void make(kind)}>
      {KINDS[kind].add}
    </Button>
  );
  const problemLine = (kind: DocKind) =>
    problem?.kind === kind ? (
      <p role="alert" className="type-caption text-critical-text">
        {problem.words}
      </p>
    ) : null;

  if (docs === null && !failed) {
    return (
      <div role="group" aria-busy="true" aria-label="Loading artifacts" className="flex flex-col gap-5">
        <Skeleton variant="row" />
        <Skeleton variant="row" />
      </div>
    );
  }
  if (docs === null) {
    return <EmptyState tone="critical" overline="Artifacts" title="Artifacts couldn't be loaded." body="Check your connection, then try again." actionLabel="Try again" onAction={again} />;
  }

  if (docs.length === 0 && withDiff.length === 0 && pages.length === 0) {
    return (
      <div data-tab="artifacts" className="flex flex-col gap-2">
        <EmptyState overline="Artifacts · 0" title="Nothing made yet." body="Canvases, notes, pages and diffs from this chat appear here." action={newButton("canvas", "secondary")} />
        {problemLine("canvas")}
      </div>
    );
  }

  const docSection = (kind: DocKind) => {
    const list = docs.filter((doc) => doc.kind === kind).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const words = KINDS[kind];
    return (
      <section aria-label={words.section} className="flex flex-col gap-2">
        <SectionHeader title={words.section} count={list.length} level={3} action={newButton(kind)} />
        {problemLine(kind)}
        {list.length > 0 && (
          <ul aria-label={words.section} className="flex flex-col gap-2">
            {list.map((doc) => (
              <li key={doc.id} data-doc={doc.id}>
                <ArtifactCard
                  icon={words.icon}
                  title={doc.title}
                  meta={metaLine(words.word, <When at={doc.updatedAt} prefix="edited" />)}
                  href={docPath(doc.id)}
                  onClick={plainPress(() => {
                    onLeave?.();
                    openBeside(kind, doc.id);
                  })}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  };

  return (
    <div data-tab="artifacts" className="flex flex-col gap-6">
      {failed && (
        <p role="alert" className="type-caption text-critical-text">
          These may be out of date.{" "}
          <Button variant="link" size="xs" onClick={again}>
            Try again
          </Button>
        </p>
      )}
      {docSection("canvas")}
      {docSection("note")}
      {withDiff.length > 0 && (
        <section aria-label="Diffs" className="flex flex-col gap-2">
          <SectionHeader title="Diffs" count={withDiff.length} level={3} />
          <ul aria-label="Diffs" className="flex flex-col gap-2">
            {withDiff.map((task) => (
              <li key={task.id} data-diff={task.id}>
                <ArtifactCard
                  icon="compare"
                  title={task.title}
                  meta={diffMeta(task, diffs[task.id])}
                  href={taskReviewPath(task.id)}
                  onClick={plainPress(() => {
                    onLeave?.();
                    openBeside("diff", task.id);
                  })}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      {pages.length > 0 && (
        <section aria-label="Pages in view" className="flex flex-col gap-2">
          {/* Only the loaded messages are known, so no count. */}
          <SectionHeader title="Pages in view" level={3} />
          <ul aria-label="Pages in view" className="flex flex-col gap-2">
            {pages.map((page) => (
              <li key={page.at} data-page={page.at}>
                <ArtifactCard
                  icon="code"
                  title={page.title}
                  meta={metaLine("HTML", `${counted(page.lines, "line")}`, <When at={page.createdAt} />)}
                  onClick={() => {
                    onLeave?.();
                    showPage(page, messageIds);
                  }}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
