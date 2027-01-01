import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdaptiveMenu, AdaptiveMenuItem, Button, buttonVariants, ConfirmDialog, diffLineKey, DiffSection, EmptyState, Icon, IconButton, ListRow, SegmentedToggle, SegmentedToggleItem, Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, Skeleton, type DiffGap, type DiffLine } from "@unicron/ui";
import { isTaskActive, type LineNote, type TaskView } from "@warpcore/contracts";
import { counted } from "../../shell/format";
import { useClaimPrimary } from "../../shell/primary";
import { RowChevron } from "../../shell/row-group";
import { useToast } from "../../shell/toasts";
import { approveWord, changedFiles, isGenerated, mostFirst, shortName, type ChangedFile } from "../../tasks/changed-files";
import { useCombined } from "../../tasks/combined";
import { useNeedsYou } from "../../tasks/tasks-state";
import { api, ApiFailure, wordsFor } from "../api";
import { useConversation } from "../conversation-state";
import { useContextControls } from "../panel-state";
import { useChatTasks, type Changes } from "./data";
import { FileCounts, FileLine } from "./file-bits";
import { JumpMenu, type FileOrder } from "./jump-menu";
import { CommentsList } from "./comments-list";
import { howItWent, useComments, type Comments } from "./comments-state";
import { CommentBox, CommentCard, EditBox, type LineComment } from "./line-notes";
import { lineFor, withSame } from "./same-lines";
import { BelowBody, AboveBody, usePanelHead, usePanelSlots } from "./slots";

const CombinedSkill = lazy(() => import("../../tasks/combine-card").then((m) => ({ default: m.CombinedSkill })));

/** Lines drawn before the rest of the files wait folded: a long list of changes still opens at once. */
const LINES_OPEN = 1_500;

/** What someone did with a piece of work's changes. Kept while the app runs, so the panel can close, or fill the window, and lose none of it. */
type Kept = { /** A combined skill, read whole. */ reading: boolean; leftOut: ReadonlySet<string>; whole: boolean; split: boolean; order: FileOrder; since: "latest" | "all"; replying: { path: string; key: string; edits?: boolean; /** The note being reworded. */ note?: string } | null; words: string; /** Comments go to the agent. */ toAgent: boolean; /** Every comment, in place of the files. */ listing: boolean; /** Back from there, a phone starts at its list of files. */ fromList: boolean; /** The comment to show, resolved or not. */ showing: string | null };
const kept = new Map<string, Kept>();
const START: Kept = { reading: true, leftOut: new Set(), whole: false, split: true, order: "size", since: "latest", replying: null, words: "", toAgent: true, listing: false, fromList: false, showing: null };

/** The files the person left out here, for sending the work from somewhere else. */
export const leftOutOf = (taskId: string) => [...(kept.get(taskId)?.leftOut ?? [])];

function useKept(taskId: string) {
  const [, draw] = useState(0);
  const now = kept.get(taskId) ?? START;
  const set = useCallback(
    (change: Partial<Kept>, quietly = false) => {
      kept.set(taskId, { ...(kept.get(taskId) ?? START), ...change });
      if (!quietly) draw((n) => n + 1);
    },
    [taskId],
  );
  return [now, set] as const;
}

const byFolder = (a: ChangedFile, b: ChangedFile) => Number(isGenerated(a.path)) - Number(isGenerated(b.path)) || a.path.localeCompare(b.path);
/** What scrolls the tab: the panel's body, a sheet's, or a fold's pane. */
function scrollerOf(el: HTMLElement | null): HTMLElement | null {
  for (let at = el?.parentElement ?? null; at; at = at.parentElement) if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  return null;
}
/** The comment come to, in view. Whether it's there. */
function comeTo(root: HTMLElement | null, id: string | null): boolean {
  const card = id && root?.querySelector<HTMLElement>(`[data-line-note="${id}"]`);
  if (card) card.scrollIntoView({ block: "center" });
  return Boolean(card);
}

/**
 * What the work in this chat changed (Sean, 2026-12-26): a quick look with the agent before the pull request, never a
 * review of its own. Every file in one scroll, most changed first; a word about a line goes into the chat.
 */
export function ChangesTab({ changes }: { changes: Changes }) {
  const { task, diff } = changes;
  const { form } = usePanelSlots();
  const { messages, answer } = useConversation();
  const comments = useComments(task.sessionId);
  const [now, keep] = useKept(task.id);
  const { order, since, leftOut } = now;
  const latest = changes.latest;
  const combined = useCombined(task);
  const showLatest = latest !== null && since === "latest";
  const all = useMemo(() => changedFiles(diff, task.waiting?.kind === "proposal" ? task.waiting.files : null).sort(order === "size" ? mostFirst : byFolder), [diff, order, task.waiting]);
  const fixed = useMemo(() => (latest ? changedFiles(latest, null).sort(mostFirst) : []), [latest]);
  const files = showLatest ? fixed : all;

  if (now.listing) return <CommentsList comments={comments} canSend={hears(task)} onBack={() => keep({ listing: false, fromList: true, showing: null })} onGo={(it) => keep({ listing: false, fromList: false, since: "all", showing: it.id })} />;
  if (diff === null && all.length === 0)
    return (
      <div role="status" aria-label="Loading changes" className="flex flex-col gap-3 p-4">
        <Skeleton variant="row" />
        <Skeleton variant="row" />
      </div>
    );
  if (all.length === 0) return <EmptyState size="sm" icon="compare" title="No changes" />;
  if (combined && now.reading)
    return (
      <div data-tab="changes" className="flex flex-col">
        <AboveBody>
          <ReadToggle reading keep={keep} />
        </AboveBody>
        <Suspense fallback={null}>
          <CombinedSkill combined={combined} />
        </Suspense>
        <Decision task={task} files={all} leftOut={leftOut} />
      </div>
    );

  const parts = { task, combined: Boolean(combined), files, all, showLatest, hasLatest: latest !== null, latestPaths: fixed.map((it) => it.path), keep, leftOut, now, messages, answer, comments };
  return form === "phone" ? <PhoneChanges {...parts} /> : <AllChanges {...parts} />;
}

/** Work asked for in a chat hears a word about a line while its changes still wait there. */
const hears = (task: TaskView) => task.asked && (task.waiting?.kind === "proposal" || isTaskActive(task.state));
const openCount = (comments: Comments) => (comments.all ?? []).filter((it) => !it.resolved).length;

type Parts = {
  /** It makes one skill, which can be read whole. */
  combined: boolean;
  comments: Comments;
  task: TaskView;
  /** The ones shown: all of them, or what the last round changed. */
  files: ChangedFile[];
  all: ChangedFile[];
  showLatest: boolean;
  hasLatest: boolean;
  latestPaths: string[];
  leftOut: ReadonlySet<string>;
  now: Kept;
  keep: (change: Partial<Kept>, quietly?: boolean) => void;
} & Pick<ReturnType<typeof useConversation>, "messages" | "answer">;

function SinceToggle({ keep, showLatest }: Pick<Parts, "keep" | "showLatest">) {
  return (
    <SegmentedToggle size="sm" aria-label="Which changes" value={showLatest ? "latest" : "all"} onValueChange={(next) => keep({ since: next as Kept["since"] })}>
      <SegmentedToggleItem value="latest">Latest fix</SegmentedToggleItem>
      <SegmentedToggleItem value="all">All changes</SegmentedToggleItem>
    </SegmentedToggle>
  );
}

/** One skill from two: read it as a skill, or see what changed in each file. */
function ReadToggle({ reading, keep }: { reading: boolean; keep: Parts["keep"] }) {
  return (
    <SegmentedToggle size="sm" aria-label="How to show it" value={reading ? "skill" : "changes"} onValueChange={(next) => keep({ reading: next === "skill" })}>
      <SegmentedToggleItem value="changes">Changes only</SegmentedToggleItem>
      <SegmentedToggleItem value="skill">Whole skill</SegmentedToggleItem>
    </SegmentedToggle>
  );
}

function WholeToggle({ whole, keep }: { whole: boolean; keep: Parts["keep"] }) {
  return (
    <SegmentedToggle size="sm" aria-label="How much of each file" value={whole ? "whole" : "changes"} onValueChange={(next) => keep({ whole: next === "whole" })}>
      <SegmentedToggleItem value="changes">Changes only</SegmentedToggleItem>
      <SegmentedToggleItem value="whole">Whole file</SegmentedToggleItem>
    </SegmentedToggle>
  );
}

function AllChanges({ task, combined, files, all, showLatest, hasLatest, latestPaths, leftOut, keep, now: { whole, split, order, replying, toAgent, showing }, messages, answer, comments }: Parts) {
  const { form } = usePanelSlots();
  const { changes: asked } = useContextControls();
  const root = useRef<HTMLDivElement>(null);
  const [folds, setFolds] = useState<Readonly<Record<string, boolean>>>({});
  const [at, setAt] = useState(-1);
  const [canRead, setCanRead] = useState(true);
  const noText = useCallback(() => setCanRead(false), []);
  const parts = () => Array.from(root.current?.querySelectorAll<HTMLElement>("[data-file]") ?? []);
  const scroller = () => scrollerOf(root.current);

  const startsOpen = useMemo(() => {
    let lines = 0;
    return new Set(files.filter((it) => !isGenerated(it.path) && (lines += it.lines?.length ?? 0) - (it.lines?.length ?? 0) < LINES_OPEN).map((it) => it.path));
  }, [files]);
  const isOpen = (path: string) => folds[path] ?? startsOpen.has(path);

  const fold = useCallback((path: string, open: boolean) => setFolds((was) => ({ ...was, [path]: open })), []);
  // The file gone to stays at the top while the ones above it still fill in, until the person scrolls.
  const holding = useRef<string | null>(null);
  // The comment pressed in the list, which this came from: until the person scrolls.
  const coming = useRef(showing);
  const align = useCallback(() => {
    const part = Array.from(root.current?.querySelectorAll<HTMLElement>("[data-file]") ?? []).find((it) => it.dataset.file === holding.current);
    const box = scrollerOf(root.current);
    if (part && comeTo(part, coming.current)) return;
    if (part && box) box.scrollTop += part.getBoundingClientRect().top - box.getBoundingClientRect().top;
  }, []);
  const goTo = useCallback(
    (path: string) => {
      setFolds((was) => ({ ...was, [path]: true }));
      holding.current = path;
      setAt(files.findIndex((it) => it.path === path));
      // Once it's drawn open.
      requestAnimationFrame(align);
    },
    [align, files],
  );
  useEffect(() => {
    const box = scrollerOf(root.current);
    if (!box || !root.current || typeof ResizeObserver === "undefined") return;
    const free = () => {
      holding.current = null;
      coming.current = null;
    };
    const grown = new ResizeObserver(align);
    grown.observe(root.current);
    const ways = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
    ways.forEach((way) => box.addEventListener(way, free, { passive: true }));
    return () => {
      grown.disconnect();
      ways.forEach((way) => box.removeEventListener(way, free));
    };
  }, [align]);
  // A file asked for by name, on the work card or in Files.
  const wanted = asked.taskId === task.id ? asked.path : null;
  useEffect(() => {
    if (!wanted) return;
    if (showLatest && !files.some((it) => it.path === wanted)) return keep({ since: "all" });
    goTo(wanted);
    // Only a new ask moves the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked.n, wanted, showLatest]);

  useEffect(() => {
    const box = scroller();
    if (!box) return;
    const look = () => {
      // Near the end a file gone to can't reach the top, and is still the one being looked at.
      if (holding.current !== null) return setAt(files.findIndex((it) => it.path === holding.current));
      const top = box.getBoundingClientRect().top + 1;
      setAt(box.scrollTop < 1 ? -1 : parts().filter((it) => it.getBoundingClientRect().top <= top).length - 1);
    };
    look();
    box.addEventListener("scroll", look, { passive: true });
    return () => box.removeEventListener("scroll", look);
  }, [files]);

  const others = all.length - files.length;
  const step = (by: 1 | -1) => {
    const box = scroller();
    if (!box) return;
    const next = by === 1 ? at + 1 : Math.max(0, at - (at >= 0 && parts()[at]!.getBoundingClientRect().top < box.getBoundingClientRect().top - 1 ? 0 : 1));
    if (files[next]) goTo(files[next]!.path);
  };

  return (
    <div ref={root} data-tab="changes" className={`flex flex-col ${form === "sheet" ? "-mx-4" : ""}`}>
      <AboveBody>
        {hasLatest && <SinceToggle keep={keep} showLatest={showLatest} />}
        {!!comments.all?.length && (
          <Button variant="secondary" size="sm" aria-label={`Comments, ${openCount(comments)} open`} onClick={() => keep({ listing: true })}>
            <Icon name="chat" data-icon="inline-start" />
            {openCount(comments)}
          </Button>
        )}
        {showLatest ? (
          <span className="ms-auto type-caption text-text-secondary">{counted(files.length, "file")}</span>
        ) : (
          <>
            <JumpMenu files={files} leftOut={leftOut} current={files[at] ?? null} order={order} onOrder={(next) => keep({ order: next })} onPick={goTo} />
            <span className="flex items-center">
              <IconButton icon="chevron--up" size="icon-sm" label="Previous file" disabled={at < 0} onClick={() => step(-1)} />
              <IconButton icon="chevron--down" size="icon-sm" label="Next file" disabled={at >= files.length - 1} onClick={() => step(1)} />
            </span>
            <span className="ms-auto flex flex-wrap items-center gap-2">
              {form === "full" && (
                <SegmentedToggle size="sm" aria-label="Layout" value={split ? "split" : "one"} onValueChange={(next) => keep({ split: next === "split" })}>
                  <SegmentedToggleItem value="one">One column</SegmentedToggleItem>
                  <SegmentedToggleItem value="split">Side by side</SegmentedToggleItem>
                </SegmentedToggle>
              )}
              {combined ? <ReadToggle reading={false} keep={keep} /> : canRead && <WholeToggle whole={whole} keep={keep} />}
            </span>
          </>
        )}
      </AboveBody>
      {files.map((file) => (
        <div key={file.path} data-file={file.path}>
          <File
            task={task}
            file={file}
            open={isOpen(file.path)}
            onFold={fold}
            whole={whole && canRead && !showLatest}
            split={form === "full" && split && !showLatest}
            readable={canRead && !showLatest}
            onUnreadable={noText}
            fixed={latestPaths.includes(file.path)}
            leftOut={leftOut}
            fileCount={all.length}
            keep={keep}
            replyKey={replying?.path === file.path ? replying.key : null} edits={replying?.path === file.path && replying.edits === true}
            note={replying?.path === file.path ? replying.note : undefined}
            toAgent={toAgent}
            showing={showing}
            messages={messages}
            answer={answer}
            comments={comments}
          />
        </div>
      ))}
      {showLatest && others > 0 && <p className="px-4 py-6 text-center type-caption text-text-secondary">{others === 1 ? "The other file hasn't changed since." : `The other ${others} files haven't changed since.`}</p>}
      <Decision task={task} files={all} leftOut={leftOut} />
    </div>
  );
}

type FileProps = {
  task: TaskView;
  file: ChangedFile;
  open: boolean;
  onFold?: (path: string, open: boolean) => void;
  whole: boolean;
  split: boolean;
  /** The file as it was can be read, so what stayed the same can be shown. */
  readable: boolean;
  onUnreadable: () => void;
  /** The last round changed it. */
  fixed: boolean;
  leftOut: ReadonlySet<string>;
  fileCount: number;
  headless?: boolean;
  /** The line being answered or edited, by `diffLineKey`. */
  replyKey: string | null;
  /** It's being edited. */
  edits: boolean;
  /** The note being reworded there. */
  note: string | undefined;
  toAgent: boolean;
  showing: string | null;
} & Pick<Parts, "keep" | "messages" | "answer" | "comments">;

const noteOf = (task: TaskView, path: string, line: DiffLine): LineNote => ({ taskId: task.id, path, line: (line.kind === "removed" ? line.oldNumber : line.newNumber) ?? 1, side: line.kind === "removed" ? "old" : "new", code: line.text.slice(0, 2_000) });

const File = memo(function File({ task, file, open, onFold, whole, split, readable, onUnreadable, fixed, leftOut, fileCount, keep, replyKey, edits, note, toAgent, showing, messages, answer, comments, headless = false }: FileProps) {
  const toast = useToast();
  const { put } = useChatTasks();
  const { form } = usePanelSlots();
  const [before, setBefore] = useState<string | null>(null);
  const [shown, setShown] = useState<ReadonlySet<number>>(new Set());
  const [held, setHeld] = useState<DiffLine | null>(null);
  const from = file.previousPath ?? file.path;
  const isNew = file.state === "added";
  const wanted = open && !isNew && readable && (whole || shown.size > 0);
  useEffect(() => {
    if (!wanted || before !== null) return;
    let current = true;
    api.taskFile(task.id, from).then(
      (text) => current && setBefore(text),
      (err: unknown) => current && err instanceof ApiFailure && err.status === 404 && onUnreadable(),
    );
    return () => {
      current = false;
    };
  }, [before, from, onUnreadable, task.id, wanted]);
  const lines = useMemo(() => (before === null || !file.lines || (!whole && shown.size === 0) ? (file.lines ?? []) : withSame(file.lines, before, whole ? "all" : shown)), [before, file.lines, shown, whole]);

  const talks = hears(task);
  const notes = useMemo(() => {
    const here = new Map<string, LineComment[]>();
    for (const comment of comments.all ?? []) {
      if (comment.place.taskId !== task.id || comment.place.path !== file.path || (comment.resolved && comment.id !== showing)) continue;
      const line = lineFor(lines, comment.place);
      if (!line) continue;
      const { newest, ...went } = howItWent(comment, messages, task);
      const key = diffLineKey(line);
      here.set(key, [...(here.get(key) ?? []), { ...went, comment, changed: newest && !went.working && fixed }]);
    }
    return here;
  }, [comments.all, file.path, fixed, lines, messages, showing, task]);

  // Only what waits to be sent can be changed by hand, and only by someone who may send it.
  const canEdit = (line: DiffLine) => task.waiting?.kind === "proposal" && !task.waiting.applyBlocked && line.kind !== "removed" && line.newNumber != null;
  const edit = (line: DiffLine) => keep({ replying: { path: file.path, key: diffLineKey(line), edits: true }, words: line.text });
  const save = (line: DiffLine, text: string) =>
    api.editTaskLine(task.id, { path: file.path, line: line.newNumber!, code: line.text, text }).then(
      (next) => {
        put(next);
        keep({ replying: null, words: "" });
        return true;
      },
      (err: unknown) => {
        toast(wordsFor(err));
        return false;
      },
    );
  const comment = (line: DiffLine) => keep({ replying: { path: file.path, key: diffLineKey(line) }, words: "" });
  const closeBox = () => keep({ replying: null, words: "" });
  const copy = (line: DiffLine) =>
    void navigator.clipboard?.writeText(line.text).then(
      () => toast("Copied"),
      () => toast("Couldn't copy"),
    );
  const out = leftOut.has(file.path);
  const canLeaveOut = task.waiting?.kind === "proposal" && !task.waiting.applyBlocked && (out || fileCount - leftOut.size > 1);
  const toggleOut = () => {
    const next = new Set(leftOut);
    if (!next.delete(file.path)) next.add(file.path);
    keep({ leftOut: next });
  };

  return (
    <>
      <DiffSection
        path={file.path}
        previousPath={file.previousPath}
        state={file.state}
        lines={lines}
        open={open}
        onOpenChange={onFold && ((next) => onFold(file.path, next))}
        headless={headless}
        split={split}
        wrap={form === "phone"}
        leftOut={out}
        badge={out ? "Left out" : undefined}
        actions={
          <AdaptiveMenu title={file.path} trigger={<IconButton icon="overflow-menu--horizontal" size="icon-sm" label={`More for ${file.path}`} />}>
            {task.waiting?.kind === "proposal" && (
              <AdaptiveMenuItem icon={out ? "undo" : "subtract"} disabled={!canLeaveOut} onSelect={toggleOut}>
                {out ? "Put it back" : "Leave it out"}
              </AdaptiveMenuItem>
            )}
            <AdaptiveMenuItem icon="copy" onSelect={() => void navigator.clipboard?.writeText(file.path).then(() => toast("Copied"))}>
              Copy path
            </AdaptiveMenuItem>
          </AdaptiveMenu>
        }
        onShowSame={readable ? (gap: DiffGap) => setShown((was) => new Set([...was, gap.from])) : undefined}
        lineActions={
          form === "phone"
            ? undefined
            : (line) => (
                <>
                  <IconButton icon="chat" size="icon-sm" label="Comment" onClick={() => comment(line)} />
                  {canEdit(line) && <IconButton icon="edit" size="icon-sm" label="Edit line" onClick={() => edit(line)} />}
                  <IconButton icon="copy" size="icon-sm" label="Copy line" onClick={() => copy(line)} />
                </>
              )
        }
        onLineHold={setHeld}
        markedLine={replyKey ?? [...notes.keys()].at(-1) ?? null}
        lineNote={(line) => {
          const key = diffLineKey(line);
          const said = notes.get(key);
          if (!said && key !== replyKey) return null;
          return (
            <div className="flex flex-col gap-2">
              {said
                ?.filter((it) => it.comment.id !== note || key !== replyKey)
                .map((it) => <CommentCard key={it.comment.id} on={it} comments={comments} canSend={talks} onEdit={() => keep({ replying: { path: file.path, key, note: it.comment.id }, words: it.comment.body })} />)}
              {key === replyKey && edits && canEdit(line) && <EditBox line={line.newNumber!} start={kept.get(task.id)?.words ?? line.text} onChange={(next) => keep({ words: next }, true)} onCancel={() => keep({ replying: null, words: "" })} onSave={(next) => save(line, next)} />}
              {key === replyKey && !edits && (
                <CommentBox
                  line={noteOf(task, file.path, line).line}
                  start={kept.get(task.id)?.words ?? ""}
                  toAgent={talks && !note ? toAgent : null}
                  onToAgent={(next) => keep({ toAgent: next })}
                  onChange={(next) => keep({ words: next }, true)}
                  onCancel={closeBox}
                  onDone={async (next) => {
                    const about = noteOf(task, file.path, line);
                    const sends = talks && !note && toAgent;
                    const went = await (note ? comments.change(note, { body: next }) : sends ? answer(next, about) : comments.note(about, next));
                    if (went) closeBox();
                    else if (sends) toast("That didn't send");
                    return went;
                  }}
                />
              )}
            </div>
          );
        }}
      />
      <Sheet open={held !== null} onOpenChange={(next) => !next && setHeld(null)}>
        <SheetContent side="bottom">
          <SheetHeader>
            <SheetTitle>{held ? `Line ${noteOf(task, file.path, held).line}` : ""}</SheetTitle>
          </SheetHeader>
          <SheetBody>
            {held && (
              <>
                <DiffSection path={file.path} state="modified" lines={[held]} headless wrap />
                <div className="flex flex-col items-stretch gap-1">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      comment(held);
                      setHeld(null);
                    }}
                  >
                    <Icon name="chat" data-icon="inline-start" />
                    Comment
                  </Button>
                  {canEdit(held) && (
                    <Button
                      variant="ghost"
                      onClick={() => {
                        edit(held);
                        setHeld(null);
                      }}
                    >
                      <Icon name="edit" data-icon="inline-start" />
                      Edit line
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() => {
                      copy(held);
                      setHeld(null);
                    }}
                  >
                    <Icon name="copy" data-icon="inline-start" />
                    Copy line
                  </Button>
                </div>
              </>
            )}
          </SheetBody>
        </SheetContent>
      </Sheet>
    </>
  );
});

/** On a phone: the list first, then one file at a time. */
function PhoneChanges({ task, combined, files, all, showLatest, hasLatest, latestPaths, leftOut, keep, now: { whole, replying, toAgent, showing, fromList }, messages, answer, comments }: Parts) {
  const { changes: asked } = useContextControls();
  const [path, setPath] = useState<string | null>(asked.taskId === task.id && !fromList ? asked.path : null);
  useEffect(() => keep({ fromList: false }, true), [keep]);
  const [canRead, setCanRead] = useState(true);
  const noText = useCallback(() => setCanRead(false), []);
  const root = useRef<HTMLDivElement>(null);
  const at = files.findIndex((it) => it.path === path);
  const file = files[at];
  const back = useCallback(() => setPath(null), []);
  usePanelHead(useMemo(() => (file ? { title: file.path.split("/").at(-1)!, detail: `File ${at + 1} of ${files.length}`, onBack: back } : null), [at, back, file, files.length]));
  useEffect(() => {
    if (!comeTo(root.current, showing)) scrollerOf(root.current)?.scrollTo?.({ top: 0 });
    // Only another file moves it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  if (file) {
    const next = files[at + 1];
    return (
      <div ref={root} data-tab="changes" className="-mx-4 flex flex-col">
        <AboveBody>
          {canRead && !showLatest && <WholeToggle whole={whole} keep={keep} />}
          <span className="ms-auto">
            <FileCounts file={file} />
          </span>
        </AboveBody>
        <File key={file.path} task={task} file={file} open whole={whole && canRead && !showLatest} split={false} readable={canRead && !showLatest} onUnreadable={noText} fixed={latestPaths.includes(file.path)} leftOut={leftOut} fileCount={all.length} keep={keep} replyKey={replying?.path === file.path ? replying.key : null} edits={replying?.path === file.path && replying.edits === true} note={replying?.path === file.path ? replying.note : undefined} toAgent={toAgent} showing={showing} messages={messages} answer={answer} comments={comments} headless />
        <BelowBody>
          <span className="grid flex-1">
            <Button onClick={() => setPath(next?.path ?? null)}>{next ? "Next file" : "All files"}</Button>
          </span>
        </BelowBody>
      </div>
    );
  }
  return (
    <div ref={root} data-tab="changes" className="flex flex-col gap-3">
      {combined && <ReadToggle reading={false} keep={keep} />}
      {hasLatest && <SinceToggle keep={keep} showLatest={showLatest} />}
      <div role="list" aria-label="Changed files" className="-mx-4 flex flex-col">
        {!!comments.all?.length && <ListRow role="listitem" size="compact" leading={<Icon name="chat" size="sm" />} title="Comments" onClick={() => keep({ listing: true })} action={<span className="pointer-events-none flex items-center gap-2 type-meta tabular-nums"><span aria-label={`${openCount(comments)} open`}>{openCount(comments)}</span><RowChevron /></span>} />}
        {files.map((it) => (
          <FileLine key={it.path} file={it} name={shortName(it.path, files)} onClick={() => setPath(it.path)} after={<RowChevron />} />
        ))}
      </div>
      <Decision task={task} files={all} leftOut={leftOut} />
    </div>
  );
}

/** `README.md is left out`, or how many are. */
export const leftOutWords = (paths: string[]) => (paths.length === 1 ? `${paths[0]!.split("/").at(-1)} is left out` : `${paths.length} are left out`);

/** What happens to the changes, at the panel's foot. Nothing goes anywhere until one of these is pressed. */
function Decision({ task, files, leftOut }: { task: TaskView; files: readonly ChangedFile[]; leftOut: ReadonlySet<string> }) {
  const { put } = useChatTasks();
  const { refresh } = useNeedsYou();
  const { form } = usePanelSlots();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const proposal = task.waiting?.kind === "proposal" ? task.waiting : null;
  useClaimPrimary(proposal !== null);
  const out = files.filter((it) => leftOut.has(it.path)).map((it) => it.path);
  const settled = (next: TaskView) => {
    put(next);
    refresh();
  };
  const send = () => {
    setBusy(true);
    setProblem(null);
    api
      .approveTask(task.id, out)
      .then(settled, (err: unknown) => setProblem(wordsFor(err)))
      .finally(() => setBusy(false));
  };
  if (!proposal && !task.resultUrl) return null;
  const discard = (
    <Button variant={form === "phone" ? "secondary" : "ghost"} size={form === "phone" ? "default" : "sm"} disabled={busy} onClick={() => setDiscarding(true)}>
      Discard
    </Button>
  );
  const go = (
    <Button size={form === "phone" ? "default" : "sm"} loading={busy} disabled={proposal?.applyBlocked != null} disabledReason={proposal?.applyBlocked ?? undefined} onClick={send}>
      {approveWord(proposal?.applyAs ?? null, task.repo?.baseRef ?? "", task.combines)}
    </Button>
  );
  return (
    <BelowBody>
      {problem && (
        <p role="alert" className="w-full type-caption text-critical-text">
          {problem}
        </p>
      )}
      {!proposal ? (
        <a className={buttonVariants({ variant: "secondary", size: "sm" })} href={task.resultUrl!} target="_blank" rel="noreferrer">
          Open on GitHub
          <Icon name="launch" data-icon="inline-end" />
        </a>
      ) : form === "phone" ? (
        <>
          {discard}
          <span className="grid flex-1">{go}</span>
        </>
      ) : (
        <>
          {go}
          {out.length > 0 && <span className="min-w-0 truncate type-caption text-text-secondary">{`${counted(files.length - out.length, "file")}. ${leftOutWords(out)}`}</span>}
          <span className="ms-auto">{discard}</span>
        </>
      )}
      <ConfirmDialog open={discarding} onOpenChange={setDiscarding} title="Discard these changes?" confirmLabel="Discard" tone="destructive" onConfirm={() => api.taskAction(task.id, "reject").then(settled)} />
    </BelowBody>
  );
}
