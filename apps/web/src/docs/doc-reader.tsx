import { createPortal } from "react-dom";
import { lazy, Suspense, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AdaptiveMenu, AdaptiveMenuItem, AppFrameInset, AppFramePageHead, EmptyState, FloatButton, IconButton, Tabs, TabsList, TabsTrigger, useAppFrame } from "@unicron/ui";
import type { Doc, DocKind, LibraryItem, UpdateDocRequest } from "@warpcore/contracts";
import type { DocHandle, EditorMount, SyncState } from "../canvas/canvas-editor";
import type { CommentsLayout, CommentsReport } from "../canvas/comments-dock";
import { DocOpening } from "../canvas/opening";
import { api, ApiFailure } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { readDraft } from "../chat/drafts";
import { DOCS_PATH, sessionPath } from "../chat/route";
import { UNTITLED } from "../chat/title";
import { DetailChrome } from "../shell/detail-chrome";
import { clockTime, markCount, meta } from "../shell/format";
import { goBack, navigate, useRoute } from "../shell/navigation";
import { saveFile } from "../shell/save-file";
import { useViewer } from "../shell/status";
import { useToast } from "../shell/toasts";
import { DeleteDocLayer, RenameDocLayer } from "./doc-layers";
import { DocEditHead, isUntitled } from "./doc-options";
import { takeFresh } from "./fresh";
import { DocsListsReload } from "./docs-list";

const CanvasEditor = lazy(() => import("../canvas/canvas-editor"));
// Only when the Changes tab is opened, so the first screen doesn't carry the diff.
const DocChanges = lazy(() => import("./doc-changes"));

/** A doc, and its chat's title when the read that found it said one. */
type Opened = { doc: Doc; chatTitle?: string | null };
type Found = { state: "looking" } | ({ state: "open" } & Opened) | { state: "gone" } | { state: "failed" };

const KIND_WORD: Record<DocKind, { one: string; overline: string }> = {
  canvas: { one: "canvas", overline: "Canvas" },
  note: { one: "note", overline: "Note" },
};

const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");

/**
 * Finds a doc by its id (Warpcore 13): the one-doc read, `GET /api/docs/<id>`, so `/docs/<id>` works alone, shared,
 * bookmarked or on another device. Its 404 is the answer: the doc is gone (or someone else's, which looks the same).
 * Any other failure is not, so the old way is tried before saying so: the chat the address names (`?chat=`, which old
 * links still carry), then the two lists Docs reads. Only when every read answered and none holds it is the doc gone.
 */
async function findDoc(docId: string, chat: string | null): Promise<Found> {
  try {
    const item = await api.doc(docId);
    return { state: "open", doc: asDoc(item), chatTitle: item.sessionTitle };
  } catch (err) {
    if (err instanceof ApiFailure && err.status === 404) return { state: "gone" };
  }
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
    if (item) return { state: "open", doc: asDoc(item), chatTitle: item.sessionTitle };
  }
  return failed || lists.some((list) => list === null) ? { state: "failed" } : { state: "gone" };
}

/** A Library row as the doc it describes. */
const asDoc = (item: LibraryItem): Doc => ({ id: item.id, sessionId: item.sessionId, projectId: item.projectId, kind: item.kind, title: item.title, createdAt: item.createdAt, updatedAt: item.updatedAt });

/** When it was last edited, as the reader's overline says it: the clock today (`1:40 PM`), else the day (`Nov 9`). */
export function editedAt(at: string, now = new Date()): string {
  const when = new Date(at);
  if (when.toDateString() === now.toDateString()) return clockTime(when);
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
 * - Two tabs under the head: Doc, the text, and Changes, what each sitting changed (SCR-doc). The
 *   editor stays mounted behind Changes, so its connection and any unsaved typing carry on.
 * - Its name is typed in place, and chips under it hold its kind and its chat: what New doc's form asked
 *   first is set here instead (Sean, 2026-12-22). A new doc left with nothing in it isn't kept.
 * - The overflow menu holds Rename (a question-size form), Add to message (a note), Open chat and
 *   Delete (a ConfirmDialog). A canvas's comments stand beside the text when the reader has 880 px,
 *   else docked under it (U-18).
 * - `large`: over the window, with its thread beside it. The layer's head holds its actions (`actionsAt`), and its
 *   menu leads to what changed. `onDoc` hears its new name; `onGone`, that it was deleted.
 */
export function DocReader({ docId, layout, actionsAt, onDoc, onGone }: { docId: string; layout: "page" | "beside" | "large" | "cover"; actionsAt?: HTMLElement | null; onDoc?: (doc: Doc) => void; onGone?: () => void }) {
  const route = useRoute();
  const { phone } = useAppFrame();
  const { session, sessions, draft, setDraft, open } = useConversation();
  const viewer = useViewer();
  const reloadList = useContext(DocsListsReload);
  // The chat the address names: `/docs/<id>?chat=`, or the chat this stands beside.
  const chat = route.kind === "doc" ? route.chat : route.kind === "session" ? (route.thread ?? route.id) : null;
  const [found, setFound] = useState<Found>({ state: "looking" });
  const [sync, setSync] = useState<SyncState>("connecting");
  const [comments, setComments] = useState<CommentsReport | null>(null);
  // A doc New doc just made opens ready to type in, on a phone too (U-16).
  const [fresh] = useState(() => takeFresh(docId));
  const [editing, setEditing] = useState(fresh !== null);
  const [renaming, setRenaming] = useState(false);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [view, setView] = useState<"doc" | "changes">("doc");
  useEffect(() => setView("doc"), [docId]);
  const toast = useToast();
  const box = useBoxWidth();
  const [columnShown, setColumnShown] = useState(readColumnChoice);
  const showColumn = useCallback((shown: boolean) => {
    setColumnShown(shown);
    saveColumnChoice(shown);
  }, []);
  const handle = useRef<DocHandle | null>(null);
  const focusWhenLive = useRef(fresh !== null);
  const startWith = useRef(fresh?.text);
  const setHandle = useCallback((next: DocHandle | null) => {
    handle.current = next;
    if (next && startWith.current) {
      const text = startWith.current;
      startWith.current = undefined;
      focusWhenLive.current = false;
      void next.setMarkdown(text);
      return;
    }
    if (next && focusWhenLive.current) {
      focusWhenLive.current = false;
      requestAnimationFrame(() => next.focus());
    }
  }, []);

  // A doc opened with New doc and left as it was: nobody wants an empty one in the Library. Anything typed, named or
  // set keeps it, and the server checks again that it's empty.
  const untouched = useRef(fresh !== null && fresh.text === undefined);
  const onEmpty = useCallback((empty: boolean) => {
    if (!empty) untouched.current = false;
  }, []);
  const here = useRef(false);
  const latestReload = useRef(reloadList);
  latestReload.current = reloadList;
  // The list beside it was read before this one was made.
  useEffect(() => {
    if (fresh) latestReload.current?.();
  }, [fresh]);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      // After this turn, so a remount in place isn't taken for leaving.
      setTimeout(() => {
        if (here.current || !untouched.current) return;
        untouched.current = false;
        api.discardDoc(docId).then(
          () => latestReload.current?.(),
          () => {},
        );
      }, 0);
    };
  }, [docId]);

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
  // `cover`: on a phone that's the whole screen, which scrolls as one.
  const cover = layout === "cover";
  const large = cover || layout === "large";
  const phonePage = page && phone;
  const asColumn = phonePage || cover;
  const leave = () => (page ? goBack(DOCS_PATH) : goBack(chat ? sessionPath(chat) : "/"));
  const backLabel = page ? "Back to Library" : "Back to the chat";
  const chrome = (actions?: ReactNode) => (phonePage ? <DetailChrome back={{ onBack: leave, label: backLabel }} actions={actions} /> : null);

  if (found.state === "looking")
    return (
      <>
        {chrome()}
        <Column phone={phonePage} page={page}>
          <DocOpening />
        </Column>
      </>
    );
  if (found.state === "failed")
    return (
      <>
        {chrome()}
        <Column phone={phonePage} page={page}>
          <EmptyState tone="critical" title="This doc couldn't be loaded" body="Check your connection and try again." actionLabel="Try again" onAction={look} />
        </Column>
      </>
    );
  if (found.state === "gone" || sync === "refused")
    return (
      <>
        {chrome()}
        <Column phone={phonePage} page={page}>
          <EmptyState
            data-part="gone"
            title="This doc isn't here any more"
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
  // A phone reads until Edit. Everywhere else the text can be typed in at once.
  const editable = !phonePage || editing;
  const edited = `edited ${editedAt(doc.updatedAt)}`;
  // Where it can be typed in, its chips say its kind and chat; read on a phone, the line does.
  const overline = editable ? edited[0]!.toUpperCase() + edited.slice(1) : meta(words.overline, doc.sessionId ? chatTitle === undefined ? null : (chatTitle ?? UNTITLED) : null, edited);

  const change = (what: UpdateDocRequest, chatTitleNow?: string | null) => {
    untouched.current = false;
    setProblem(null);
    api.updateDoc(doc.id, what).then(
      (next) => {
        // Only this doc's own answer: another may be open by now.
        setFound((now) => (now.state === "open" && now.doc.id === next.id ? { ...now, doc: next, ...(what.sessionId !== undefined && { chatTitle: chatTitleNow ?? null }) } : now));
        reloadList?.();
      },
      (err: unknown) => setProblem(wordsFor(err)),
    );
  };

  // Into its chat's message box, unsent. Beside its own chat, the box is on screen. From Docs, that chat opens with the text in its box.
  const addToMessage = async () => {
    const text = (await handle.current?.toMarkdown())?.trim();
    if (!text) {
      setProblem("This note is empty.");
      return;
    }
    setProblem(null);
    // A doc outlives its chat (D17); with the chat gone there's no message box of its own to add to.
    const home = doc.sessionId;
    if (!home) return;
    if (session?.id === home && !page) {
      setDraft(draft.trim() ? `${draft.trimEnd()}\n\n${text}` : text);
    } else {
      const waiting = session?.id === home ? draft : readDraft(home);
      // `open` shows the chat at once, so the box set next is that chat's.
      void open(home);
      setDraft(waiting.trim() ? `${waiting.trimEnd()}\n\n${text}` : text);
    }
    toast("Added to your message, not sent");
  };

  const removed = () => {
    reloadList?.();
    if (page) navigate(DOCS_PATH, { replace: true });
    else if (onGone) onGone();
    else leave();
  };

  const size = asColumn ? "l" : "m";
  const menuLabel = `${words.overline} actions`;
  const menu = (
    <AdaptiveMenu title={menuLabel} align="end" trigger={large && !cover ? <IconButton icon="overflow-menu--horizontal" label={menuLabel} /> : <FloatButton size={size} icon="overflow-menu--horizontal" label={menuLabel} />}>
      {large && (
        <AdaptiveMenuItem icon={view === "doc" ? "compare" : "document"} onSelect={() => setView(view === "doc" ? "changes" : "doc")}>
          {view === "doc" ? "See changes" : `See the ${words.one}`}
        </AdaptiveMenuItem>
      )}
      <AdaptiveMenuItem icon="edit" onSelect={() => setRenaming(true)}>
        Rename
      </AdaptiveMenuItem>
      {doc.kind === "note" && doc.sessionId && (
        <AdaptiveMenuItem icon="document--add" onSelect={() => void addToMessage()}>
          Add to message
        </AdaptiveMenuItem>
      )}
      {doc.sessionId && !large && (
        <AdaptiveMenuItem icon="chat" onSelect={() => navigate(sessionPath(doc.sessionId!))}>
          Open chat
        </AdaptiveMenuItem>
      )}
      <AdaptiveMenuItem icon="trash-can" variant="destructive" onSelect={() => setAsking(true)}>
        Delete
      </AdaptiveMenuItem>
    </AdaptiveMenu>
  );
  // Beside the text when the reader has the room (U-18): a canvas, not on a phone, 880 px or more.
  const wide = doc.kind === "canvas" && !asColumn && box.width >= COLUMN_FROM;
  const commentsLayout: CommentsLayout = wide ? { kind: "column", shown: columnShown, onShown: showColumn } : { kind: "dock", grab: asColumn };
  // A canvas's comments, with the open count as its mark. Its words repeat the mark as drawn (`01 open`): Unicron's own words say `1`.
  // A phone has the dock's own bar under the text instead.
  const commentsButton =
    doc.kind === "canvas" && comments && !asColumn ? (
      <FloatButton size="m" icon="chat" label="Comments" mark={comments.open > 0 ? { count: comments.open, label: `${markCount(comments.open)} open` } : undefined} aria-expanded={comments.expanded} onClick={comments.toggle} />
    ) : null;
  const editButton = (
    <FloatButton
      size="l"
      icon={editing ? "checkmark" : "edit"}
      label={editing ? "Done" : "Edit"}
      onClick={() => {
        if (editing && document.activeElement instanceof HTMLElement) document.activeElement.blur();
        // Editing is done in the text, so Edit on the Changes tab goes back to it.
        if (!editing) setView("doc");
        setEditing(!editing);
      }}
    />
  );
  const actions = phonePage ? undefined : (
    <div className="flex gap-2">
      {commentsButton}
      {menu}
    </div>
  );

  // Beside a chat the pane draws the head (overline, title, Close): the reader keeps only its actions.
  const download = () => void handle.current?.toMarkdown().then((text) => saveFile(doc.title, "md", text));
  const head = large ? (
    actionsAt &&
    createPortal(
      <>
        {commentsButton}
        {cover ? <FloatButton size="l" icon="download" label="Download" onClick={download} /> : <IconButton icon="download" label="Download" onClick={download} />}
        {menu}
      </>,
      actionsAt,
    )
  ) : !page ? (
    <div data-part="actions" className="flex justify-end pb-2">
      {actions}
    </div>
  ) : editable ? (
    <DocEditHead doc={doc} chatTitle={chatTitle} overline={overline} actions={actions} onChange={change} onEnter={() => handle.current?.focus()} />
  ) : (
    <AppFramePageHead size={phone ? "sm" : "md"} gap="sm" overline={overline} title={doc.title} actions={actions} />
  );

  const mount: EditorMount = { editable, scroll: asColumn ? "column" : "self", onState: setSync, onEmpty, onComments: setComments, comments: commentsLayout };

  return (
    <>
      {chrome(
        <>
          {editButton}
          {menu}
        </>,
      )}
      <Column phone={asColumn} page={page} large={large} measure={box.measure} data-doc={doc.id} data-layout={layout} data-editing={editable || undefined}>
        <div className={READING}>
        {head}
        {problem && (
          <AppFrameInset>
            <p role="alert" className="type-caption text-critical-text pb-2">
              {problem}
            </p>
          </AppFrameInset>
        )}
        {!large && <div className="pb-2">
          <AppFrameInset>
          <Tabs value={view} onValueChange={(next) => setView(next === "changes" ? "changes" : "doc")}>
            <TabsList aria-label={words.overline} size="fill">
              <TabsTrigger value="doc">{words.overline}</TabsTrigger>
              <TabsTrigger value="changes">Changes</TabsTrigger>
            </TabsList>
          </Tabs>
          </AppFrameInset>
        </div>}
        </div>
        <div data-part="text" className={view === "doc" ? "contents" : "hidden"}>
          <Suspense fallback={<DocOpening />}>
            <CanvasEditor key={doc.id} docId={doc.id} viewer={viewer ?? "You"} dark={isDark()} comments={doc.kind === "canvas"} project={doc.projectId ?? "me"} onHandle={setHandle} mount={mount} />
          </Suspense>
        </div>
        {view === "changes" && (
          <div data-part="changes-panel" className={phonePage ? "" : "min-h-0 flex-1 overflow-y-auto pb-6 fade-y"}>
            <div className={READING}>
              <Suspense fallback={null}>
                <DocChanges docId={doc.id} />
              </Suspense>
            </div>
          </div>
        )}
      </Column>
      <RenameDocLayer
        key={`rename:${doc.id}:${doc.title}`}
        doc={doc}
        open={renaming}
        onOpenChange={setRenaming}
        onRenamed={(next) => {
          setFound({ ...found, doc: next });
          onDoc?.(next);
          reloadList?.();
        }}
      />
      <DeleteDocLayer doc={doc} open={asking} onOpenChange={setAsking} onDeleted={removed} />
    </>
  );
}

/** A doc's own measure: from the column's start, no wider than its text reads well. */
const READING = "mx-(--doc-centre) w-full max-w-(--c-docs-reading) px-(--page-gutter)";

/**
 * The reader's box. On a phone the page's column scrolls, under the floating chrome, with the 16 the
 * frames draw at each side. Elsewhere it fills the column, its head fixed and its text scrolling under it at the
 * column's full width; the head and the text each keep to the doc's reading width (`READING`).
 */
function Column({
  phone,
  page,
  large,
  measure,
  children,
  ...rest
}: { phone: boolean; page?: boolean; large?: boolean; measure?: (el: HTMLElement | null) => void; children: ReactNode } & Record<`data-${string}`, unknown>) {
  return (
    <div {...rest} ref={measure} className={phone ? "flex flex-col pb-6" : `flex min-h-0 w-full min-w-0 flex-1 flex-col ${page ? "pt-(--page-top)" : large ? "pt-6 [--doc-centre:auto] [--page-gutter:--spacing(6)]" : "[--page-gutter:--spacing(3)]"}`}>
      {children}
    </div>
  );
}

/** The reader's content box at least this wide puts the comments beside the text (U-18). */
const COLUMN_FROM = 880;
const COLUMN_KEY = "warpcore.comments-column";

/** Whether the comments column shows, as this device last left it. Shown until hidden. */
function readColumnChoice(): boolean {
  try {
    return localStorage.getItem(COLUMN_KEY) !== "hidden";
  } catch {
    return true;
  }
}
function saveColumnChoice(shown: boolean) {
  try {
    localStorage.setItem(COLUMN_KEY, shown ? "shown" : "hidden");
  } catch {
    // Not kept. It holds for this page.
  }
}

/** The width of the box the reader stands in (its column's parent), kept up to date. A number, with `measure` as the ref that finds the box. */
function useBoxWidth(): { width: number; measure: (el: HTMLElement | null) => void } {
  const [width, setWidth] = useState(0);
  const watching = useRef<ResizeObserver | null>(null);
  const measure = useCallback((el: HTMLElement | null) => {
    watching.current?.disconnect();
    watching.current = null;
    const box = el?.parentElement;
    if (!box) return;
    const observer = new ResizeObserver(() => setWidth(box.clientWidth));
    observer.observe(box);
    watching.current = observer;
    setWidth(box.clientWidth);
  }, []);
  return { width, measure };
}
