import { lazy, Suspense, useCallback, useContext, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AdaptiveMenu, AdaptiveMenuItem, AppFrameInset, AppFramePageHead, ConfirmDialog, EmptyState, FloatButton, Input, PageHead, useAppFrame } from "@unicron/ui";
import type { Doc, DocKind } from "@warpcore/contracts";
import type { DocHandle, EditorMount, SyncState } from "../canvas/canvas-editor";
import type { CommentsReport } from "../canvas/comments-dock";
import { DocOpening } from "../canvas/opening";
import { api, ApiFailure } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { readDraft, saveDraft } from "../chat/drafts";
import { DOCS_PATH, sessionPath } from "../chat/route";
import { UNTITLED } from "../chat/title";
import { DetailChrome } from "../shell/detail-chrome";
import { markCount, meta } from "../shell/format";
import { goBack, navigate, useRoute } from "../shell/navigation";
import { useViewer } from "../shell/status";
import { DocsListsReload } from "./docs-list";

const CanvasEditor = lazy(() => import("../canvas/canvas-editor"));

/** A doc, and its chat's title when the read that found it said one. */
type Opened = { doc: Doc; chatTitle?: string | null };
type Found = { state: "looking" } | ({ state: "open" } & Opened) | { state: "gone" } | { state: "failed" };

const KIND_WORD: Record<DocKind, { one: string; overline: string }> = {
  canvas: { one: "canvas", overline: "Canvas" },
  note: { one: "note", overline: "Note" },
};

const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");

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
    if (item)
      return {
        state: "open",
        doc: { id: item.id, sessionId: item.sessionId, kind: item.kind, title: item.title, createdAt: item.createdAt, updatedAt: item.updatedAt },
        chatTitle: item.sessionTitle,
      };
  }
  return failed || lists.some((list) => list === null) ? { state: "failed" } : { state: "gone" };
}

/** When it was last edited, as the reader's overline says it: the clock today (`13:40`), else the day (`Nov 9`). */
export function editedAt(at: string, now = new Date()): string {
  const when = new Date(at);
  if (when.toDateString() === now.toDateString()) return `${String(when.getHours()).padStart(2, "0")}:${String(when.getMinutes()).padStart(2, "0")}`;
  return when.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const isDark = () => document.documentElement.classList.contains("dark");

/**
 * A canvas or note, open to read and write (Warpcore U-17): `/docs/<id>` as a `page`, or `beside`
 * its chat. A head (the overline, the title, and the actions as float buttons), then the live
 * editor.
 *
 * - On a desktop and at medium width it can be typed in at once. Its head stays put and the text
 *   scrolls under it.
 * - On a phone it opens for reading, so scrolling never raises the keyboard. Edit makes it
 *   editable and becomes Done.
 * - The overflow menu holds Rename, Add to message (a note), Open chat and Delete. Until C3's layers,
 *   Rename turns the title into today's field, saved when you leave it.
 */
export function DocReader({ docId, layout }: { docId: string; layout: "page" | "beside" }) {
  const route = useRoute();
  const { phone } = useAppFrame();
  const { session, sessions, draft, setDraft } = useConversation();
  const viewer = useViewer();
  const reloadList = useContext(DocsListsReload);
  // The chat the address names: `/docs/<id>?chat=`, or the chat this stands beside.
  const chat = route.kind === "doc" ? route.chat : route.kind === "session" ? route.id : null;
  const [found, setFound] = useState<Found>({ state: "looking" });
  const [sync, setSync] = useState<SyncState>("connecting");
  const [comments, setComments] = useState<CommentsReport | null>(null);
  const [editing, setEditing] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState("");
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [added, setAdded] = useState<ReactNode>(null);
  const handle = useRef<DocHandle | null>(null);
  const setHandle = useCallback((next: DocHandle | null) => {
    handle.current = next;
  }, []);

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

  const page = layout === "page";
  const phonePage = page && phone;
  const leave = () => (page ? goBack(DOCS_PATH) : goBack(chat ? sessionPath(chat) : "/"));
  const backLabel = page ? "Back to Docs" : "Back to the chat";
  const chrome = (actions?: ReactNode) => (phonePage ? <DetailChrome back={{ onBack: leave, label: backLabel }} actions={actions} /> : null);

  if (found.state === "looking")
    return (
      <>
        {chrome()}
        <Column phone={phonePage}>
          <DocOpening />
        </Column>
      </>
    );
  if (found.state === "failed")
    return (
      <>
        {chrome()}
        <Column phone={phonePage}>
          <EmptyState tone="critical" overline="Docs" title="This doc couldn't be loaded." body="Check your connection and try again." actionLabel="Try again" onAction={look} />
        </Column>
      </>
    );
  if (found.state === "gone" || sync === "refused")
    return (
      <>
        {chrome()}
        <Column phone={phonePage}>
          <EmptyState
            data-part="gone"
            overline="Docs"
            title="This doc isn't here any more."
            body="It may have been deleted, on this device or another."
            actionLabel="All docs"
            onAction={() => navigate(DOCS_PATH, { replace: page })}
          />
        </Column>
      </>
    );

  const { doc } = found;
  const words = KIND_WORD[doc.kind];
  const chatTitle = found.chatTitle !== undefined ? found.chatTitle : sessions.find((s) => s.id === doc.sessionId)?.title;
  const overline = meta(words.overline, chatTitle === undefined ? null : (chatTitle ?? UNTITLED), `edited ${editedAt(doc.updatedAt)}`);
  // A phone reads until Edit. Everywhere else the text can be typed in at once.
  const editable = !phonePage || editing;

  const startRename = () => {
    setTitle(doc.title);
    setProblem(null);
    setRenaming(true);
  };
  const saveTitle = () => {
    setRenaming(false);
    const trimmed = title.trim();
    if (!trimmed || trimmed === doc.title) return;
    api.renameDoc(doc.id, trimmed).then(
      (next) => {
        setFound({ ...found, doc: next });
        reloadList?.();
      },
      (err: unknown) => setProblem(wordsFor(err)),
    );
  };
  const onTitleKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.currentTarget.blur();
    if (e.key === "Escape") {
      e.preventDefault();
      setTitle(doc.title);
      setRenaming(false);
    }
  };

  // Into its chat's message box, unsent. That chat may not be the one on screen, or no chat may be:
  // the text then waits in that chat's draft, which is where its box starts from when it opens.
  const addToMessage = async () => {
    const text = (await handle.current?.toMarkdown())?.trim();
    if (!text) {
      setAdded(null);
      setProblem("This note is empty.");
      return;
    }
    setProblem(null);
    if (session?.id === doc.sessionId) {
      setDraft(draft.trim() ? `${draft.trimEnd()}\n\n${text}` : text);
      setAdded("Added to your message. It isn't sent yet.");
      return;
    }
    const waiting = readDraft(doc.sessionId);
    saveDraft(doc.sessionId, waiting.trim() ? `${waiting.trimEnd()}\n\n${text}` : text);
    setAdded(
      <>
        Added to your message in its chat. It isn't sent yet.{" "}
        <a href={sessionPath(doc.sessionId)} className="text-primary-text underline underline-offset-4">
          Open chat
        </a>
      </>,
    );
  };

  const remove = () =>
    api.deleteDoc(doc.id).then(
      () => {
        reloadList?.();
        if (page) navigate(DOCS_PATH, { replace: true });
        else leave();
      },
      (err: unknown) => {
        setProblem(wordsFor(err));
        throw err;
      },
    );

  const size = phonePage ? "l" : "m";
  const menu = (
    <AdaptiveMenu title={`${words.overline} actions`} align="end" trigger={<FloatButton size={size} icon="overflow-menu--horizontal" label={`${words.overline} actions`} />}>
      <AdaptiveMenuItem icon="edit" onSelect={startRename}>
        Rename
      </AdaptiveMenuItem>
      {doc.kind === "note" && (
        <AdaptiveMenuItem icon="document--add" onSelect={() => void addToMessage()}>
          Add to message
        </AdaptiveMenuItem>
      )}
      <AdaptiveMenuItem icon="chat" onSelect={() => navigate(sessionPath(doc.sessionId))}>
        Open chat
      </AdaptiveMenuItem>
      <AdaptiveMenuItem icon="trash-can" variant="destructive" onSelect={() => setAsking(true)}>
        Delete
      </AdaptiveMenuItem>
    </AdaptiveMenu>
  );
  // A canvas's comments, with the open count as its mark. Its words repeat the mark as drawn (`01 open`): Unicron's own words say `1`.
  // A canvas's comments, with the open count as its mark. Until C3 it opens the dock under the text. A phone has the dock's own bar.
  const commentsButton =
    doc.kind === "canvas" && comments && !phonePage ? (
      <FloatButton size="m" icon="chat" label="Comments" mark={comments.open > 0 ? { count: comments.open, label: `${markCount(comments.open)} open` } : undefined} aria-expanded={comments.expanded} onClick={comments.toggle} />
    ) : null;
  const editButton = (
    <FloatButton
      size="l"
      icon={editing ? "checkmark" : "edit"}
      label={editing ? "Done" : "Edit"}
      onClick={() => {
        if (editing && document.activeElement instanceof HTMLElement) document.activeElement.blur();
        setEditing(!editing);
      }}
    />
  );
  const beside = !page ? <FloatButton size="m" icon="arrow--left" label={backLabel} onClick={leave} /> : null;
  const actions = phonePage ? undefined : (
    <div className="flex gap-2">
      {beside}
      {commentsButton}
      {menu}
    </div>
  );

  const head = renaming ? (
    <AppFrameInset>
      <div className="flex flex-col gap-1 pb-4">
        <p className="type-overline text-muted-foreground">{overline}</p>
        <Input aria-label={`Title of this ${words.one}`} autoFocus maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} onKeyDown={onTitleKey} />
      </div>
    </AppFrameInset>
  ) : page ? (
    <AppFramePageHead size={phone ? "sm" : "md"} gap="sm" overline={overline} title={doc.title} actions={actions} />
  ) : (
    <PageHead size="sm" overline={overline} title={doc.title} actions={actions} />
  );

  const mount: EditorMount = { editable, scroll: phonePage ? "column" : "self", onState: setSync, onComments: setComments };

  return (
    <>
      {chrome(
        <>
          {editButton}
          {menu}
        </>,
      )}
      <Column phone={phonePage} reading data-doc={doc.id} data-layout={layout} data-editing={editable || undefined}>
        {head}
        {problem && (
          <AppFrameInset>
            <p role="alert" className="type-caption text-critical-text pb-2">
              {problem}
            </p>
          </AppFrameInset>
        )}
        {added && (
          <AppFrameInset>
            <p role="status" className="type-caption text-muted-foreground pb-2">
              {added}
            </p>
          </AppFrameInset>
        )}
        <Suspense fallback={<DocOpening />}>
          <CanvasEditor key={doc.id} docId={doc.id} viewer={viewer ?? "You"} dark={isDark()} comments={doc.kind === "canvas"} onHandle={setHandle} mount={mount} />
        </Suspense>
      </Column>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`Delete this ${words.one}?`}
        description={`${doc.title} will be gone for good, on every device.`}
        confirmLabel="Delete"
        tone="destructive"
        onConfirm={remove}
      />
    </>
  );
}

/**
 * The reader's box. On a phone the page's column scrolls, under the floating chrome, with the 16 the
 * frames draw at each side. Elsewhere it fills the column and keeps to the doc's reading width, its
 * head fixed and its text scrolling under it.
 */
function Column({ phone, reading = false, children, ...rest }: { phone: boolean; reading?: boolean; children: ReactNode } & Record<`data-${string}`, unknown>) {
  return (
    <div {...rest} className={phone ? "flex flex-col pb-6" : `flex h-full min-h-0 w-full min-w-0 flex-col ${reading ? "max-w-(--c-docs-reading)" : ""}`}>
      {children}
    </div>
  );
}
