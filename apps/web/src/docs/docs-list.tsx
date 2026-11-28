import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppFramePageHead, Banner, Button, EmptyState, FilterChip, FilterChipGroup, FloatButton, ListRow, NativeSelect, NativeSelectOption, SearchField, SectionHeader, Skeleton, useAppFrame } from "@unicron/ui";
import type { DocKind, LibraryItem, LibraryPage, TaskView } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { hasDiff } from "../chat/context-panel/state";
import { docPath, sessionPath, taskReviewPath } from "../chat/route";
import { UNTITLED } from "../chat/title";
import { TASKS_CAP, useAllTasks } from "../tasks/tasks-state";
import { metaLine, When } from "../shell/when";
import { useOpenCreate } from "../shell/create";
import { cappedCount, count, counted } from "../shell/format";
import type { SectionRefresh } from "../shell/refresh";
import { useProjectNames } from "../shell/projects";
import { DocRow } from "./doc-row";

/** The server sends the newest 100 of each kind (`LIBRARY_PAGE` in the API). */
export const DOCS_CAP = 100;

const KINDS: { kind: DocKind; heading: string }[] = [
  { kind: "canvas", heading: "Canvases" },
  { kind: "note", heading: "Notes" },
];

/** Asks the Docs list to read again: a doc was renamed or deleted in the reader. Null outside Docs. */
export const DocsListsReload = createContext<(() => void) | null>(null);

/** One kind's read: its docs, newest edit first, or null before the first answer; whether the last read failed; and whether older ones may wait. */
type Read<T = LibraryItem> = { items: T[] | null; failed: boolean; more?: boolean };
/** What can be read further back: a doc kind, or pages (G6). */
type Older = DocKind | "page";
export type DocsLists = Record<DocKind, Read> & {
  /** G6: the pages chats made, newest first. */
  pages: Read<LibraryPage>;
  /** G6: the changes tasks proposed or made, newest first (from the tasks list). */
  changes: Read<TaskView>;
  load: () => Promise<void>;
  /** G6: the next 100 of one kind, older than the last one shown. */
  loadMore: (kind: Older) => Promise<void>;
  loadingMore: Older | null;
};

const newestFirst = (items: LibraryItem[]) => [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
const EMPTY: Read<never> = { items: null, failed: false };

/**
 * The reads the Library makes, `GET /api/docs?kind=canvas` and `?kind=note` (each its own newest 100),
 * `GET /api/pages`, and the tasks with a diff. A read that fails keeps the last good answer, and says
 * it failed. Load more adds the next 100 of one kind under what's there.
 */
export function useDocsLists(): DocsLists {
  const [reads, setReads] = useState<Record<DocKind, Read> & { pages: Read<LibraryPage> }>({ canvas: EMPTY, note: EMPTY, pages: EMPTY });
  const [loadingMore, setLoadingMore] = useState<Older | null>(null);
  const tasks = useAllTasks();
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // A 401 is the shell's to say, once, as the sign-in banner (Warpcore U-04): the list keeps what it had.
  const failedRead = (key: DocKind | "pages") => (err: unknown) => {
    if (err instanceof ApiFailure && err.status === 401) return;
    if (alive.current) setReads((now) => ({ ...now, [key]: { ...now[key], failed: true } }));
  };

  const reloadTasks = tasks.load;
  const load = useCallback(
    () =>
      Promise.all([
        ...KINDS.map(({ kind }) =>
          api.library({ kind }).then((items) => {
            if (alive.current) setReads((now) => ({ ...now, [kind]: { items: newestFirst(items), failed: false, more: items.length >= DOCS_CAP } }));
          }, failedRead(kind)),
        ),
        api.pages().then((r) => {
          if (alive.current) setReads((now) => ({ ...now, pages: { items: r.items, failed: false, more: r.more } }));
        }, failedRead("pages")),
        reloadTasks(),
      ]).then(() => undefined),
    [reloadTasks],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const loadMore = useCallback(
    async (kind: Older) => {
      setLoadingMore(kind);
      try {
        if (kind === "page") {
          const last = reads.pages.items?.at(-1);
          const r = await api.pages(last?.createdAt);
          if (alive.current) setReads((now) => ({ ...now, pages: { items: [...(now.pages.items ?? []), ...r.items], failed: false, more: r.more } }));
        } else {
          const last = reads[kind].items?.at(-1);
          const items = await api.library({ kind, before: last?.updatedAt });
          if (alive.current) setReads((now) => ({ ...now, [kind]: { items: [...(now[kind].items ?? []), ...newestFirst(items)], failed: false, more: items.length >= DOCS_CAP } }));
        }
      } catch (err) {
        failedRead(kind === "page" ? "pages" : kind)(err);
      } finally {
        if (alive.current) setLoadingMore(null);
      }
    },
    [reads],
  );

  const changes = useMemo<Read<TaskView>>(
    // A failed tasks read isn't the Library's to say: Tasks says it, and a lapsed sign-in is the shell's banner.
    // Until the first answer, changes count as none, so they never hold up the rest.
    () => ({ items: tasks.tasks ? tasks.tasks.filter(hasDiff).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : tasks.failed ? [] : null, failed: false }),
    [tasks.tasks, tasks.failed],
  );

  return { ...reads, changes, load, loadMore, loadingMore };
}

/** What the lists hold, as the page says it: nothing yet, nothing at all, or some. Pages and changes count when given. */
export function docsShape(lists: Pick<DocsLists, DocKind> & Partial<Pick<DocsLists, "pages" | "changes">>) {
  const reads: Read<unknown>[] = [...KINDS.map(({ kind }) => lists[kind]), ...(lists.pages ? [lists.pages] : []), ...(lists.changes ? [lists.changes] : [])];
  const answered = reads.filter((r) => r.items !== null);
  const total = answered.reduce((n, r) => n + r.items!.length, 0);
  const failed = reads.some((r) => r.failed);
  const waiting = reads.some((r) => r.items === null && !r.failed);
  return {
    loading: waiting && answered.length === 0 && !failed,
    /** Nothing could be read, and nothing was read before. */
    unreadable: failed && answered.length === 0 && !waiting,
    /** Every kind answered, with nothing in any. */
    empty: !failed && !waiting && total === 0,
    failed,
    total,
    capped: reads.some((r) => r.more ?? (r.items?.length ?? 0) >= DOCS_CAP),
  };
}

/** `Library · 41`, with a plus when either read came back at its cap. */
export const docsOverline = (total: number, capped: boolean) => `Library · ${count(total)}${capped ? "+" : ""}`;

const ALL = "all";
const NO_PROJECT = "none";
type Shown = typeof ALL | DocKind | "page" | "change";

/** G6: the kinds the Library lists that aren't docs. */
const OTHER_KINDS: { kind: "page" | "change"; heading: string }[] = [
  { kind: "page", heading: "Pages" },
  { kind: "change", heading: "Changes" },
];

/** Pages and changes, under the same project and title filters as docs. */
function otherFilter<T extends { projectId: string | null; title: string }>(
  items: T[],
  { kind, project, words, named }: { kind: Shown; project: string; words: string; named?: ReadonlyMap<string, string> },
  of: "page" | "change",
): T[] {
  if (kind !== ALL && kind !== of) return [];
  const want = words.trim().toLowerCase();
  const loose = (item: T) => !item.projectId || (named !== undefined && !named.has(item.projectId));
  return items.filter((item) => (project === ALL || (project === NO_PROJECT ? loose(item) : item.projectId === project)) && (!want || item.title.toLowerCase().includes(want)));
}

/** One line for whichever reads failed: the kind by name when it's one, else the Library. */
function failedTitle(lists: DocsLists): string {
  const failed = [
    ["Canvases", lists.canvas.failed],
    ["Notes", lists.note.failed],
    ["Pages", lists.pages.failed],
    ["Changes", lists.changes.failed],
  ].filter(([, f]) => f);
  return failed.length === 1 ? `${failed[0]![0]} couldn't be loaded.` : "The Library couldn't be loaded.";
}

/** What a change's row says of where it stands. */
const changeState = (task: TaskView) => (task.resolution === "applied" ? "Applied" : task.resolution === "rejected" ? "Rejected" : "Waiting for review");

/** The Library's filters (coverage canvas, Library): what kind, which project, and words in the title. */
export function libraryFilter(
  items: LibraryItem[],
  { kind, project, words, named }: { kind: Shown; project: string; words: string; named?: ReadonlyMap<string, string> },
  of: DocKind,
): LibraryItem[] {
  if (kind !== ALL && kind !== of) return [];
  const want = words.trim().toLowerCase();
  // "No project" also holds docs of the project that keeps unsorted chats: it has no name to list, so its docs show no tag.
  const loose = (item: LibraryItem) => !item.projectId || (named !== undefined && !named.has(item.projectId));
  return items.filter((item) => (project === ALL || (project === NO_PROJECT ? loose(item) : item.projectId === project)) && (!want || item.title.toLowerCase().includes(want)));
}

/**
 * Every canvas and note, from every chat, in two sections (Warpcore U-16). A row opens the doc at
 * its own address, `/docs/<id>` (Warpcore 13); `openId` is the one open beside the list. Finding a doc
 * by its words is Search's job.
 */
export function DocsList({ lists, openId, refresh }: { lists: DocsLists; openId: string | null; refresh: SectionRefresh }) {
  const { phone, split } = useAppFrame();
  const openCreate = useOpenCreate();
  const projectNames = useProjectNames();
  const shape = docsShape(lists);
  const retry = () => void lists.load();
  const [kind, setKind] = useState<Shown>(ALL);
  const [project, setProject] = useState(ALL);
  const [words, setWords] = useState("");
  const projectChoices = useMemo(() => [...projectNames].sort((a, b) => a[1].localeCompare(b[1])), [projectNames]);
  const filters = { kind, project, words, named: projectNames };
  const filtered = KINDS.map(({ kind: of }) => libraryFilter(lists[of].items ?? [], filters, of));
  const pages = otherFilter(lists.pages.items ?? [], filters, "page");
  const changes = otherFilter(lists.changes.items ?? [], filters, "change");
  const nothingMatches = filtered.every((items) => items.length === 0) && pages.length === 0 && changes.length === 0;
  const tagOf = (projectId: string | null) => (projectId ? projectNames.get(projectId) : null);
  const moreButton = (of: Older, heading: string) => (
    <div className={`pt-3 ${phone ? "px-4" : ""}`}>
      <Button variant="ghost" size="sm" loading={lists.loadingMore === of} onClick={() => void lists.loadMore(of)}>
        Load more {heading.toLowerCase()}
      </Button>
    </div>
  );

  // A phone pulls to fetch again; Check again is the same, without the gesture (decisions §8). A phone has no
  // sidebar to make a doc from, so New doc stands in the head beside it (Warpcore canvas, Phone).
  const checkAgain = phone ? <FloatButton size="m" icon="renew" label="Check again" aria-busy={refresh.checking || undefined} onClick={() => void refresh.checkAgain()} /> : undefined;
  const headActions = phone ? (
    <>
      {checkAgain}
      <FloatButton size="m" icon="add" label="New doc" onClick={() => openCreate("doc")} />
    </>
  ) : undefined;

  // Empty, the page still has its head (Warpcore 27): every section shows one, so it says where you are.
  // Its New doc is the empty state's own, so the head doesn't repeat it.
  if (shape.empty)
    return (
      <section aria-label="Library" className="flex flex-col pb-6">
        <AppFramePageHead overline={docsOverline(0, false)} title="Library" actions={checkAgain} />
        {/* EmptyState keeps 16 in from the column's edge. On a phone the head is 16 in too; on a wider
            screen the head starts at the edge, so the empty state is drawn out to it: one left edge. */}
        <div className={phone ? undefined : "-mx-4"}>
          <EmptyState
            title="No docs yet."
            body="Canvases are shared with models. Notes are yours."
            action={
              <Button variant="secondary" onClick={() => openCreate("doc")}>
                New doc
              </Button>
            }
          />
        </div>
      </section>
    );

  if (shape.unreadable)
    return (
      <section aria-label="Library">
        <EmptyState tone="critical" overline="Library" title="The Library couldn't be loaded." body="Check your connection and try again." actionLabel="Try again" onAction={retry} />
      </section>
    );

  return (
    <section aria-label="Library" aria-busy={shape.loading || undefined} className="flex flex-col pb-6">
      <AppFramePageHead overline={shape.loading ? "Library · Loading" : docsOverline(shape.total, shape.capped)} title="Library" actions={headActions} />
      {!shape.loading && (
        <div data-library-filters="" className={`flex flex-wrap items-center gap-3 pb-4 ${phone ? "px-4" : ""}`}>
          <div className="w-full max-w-72">
            <SearchField aria-label="Search the Library" placeholder="Search the Library" value={words} onValueChange={setWords} />
          </div>
          <FilterChipGroup type="single" label="Kind" value={kind} onValueChange={(v) => setKind((v as Shown) || ALL)}>
            <FilterChip value={ALL}>All</FilterChip>
            {[...KINDS, ...OTHER_KINDS].map(({ kind: of, heading }) => (
              <FilterChip key={of} value={of}>
                {heading}
              </FilterChip>
            ))}
          </FilterChipGroup>
          <NativeSelect aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)}>
            <NativeSelectOption value={ALL}>All projects</NativeSelectOption>
            {projectChoices.map(([id, name]) => (
              <NativeSelectOption key={id} value={id}>
                {name}
              </NativeSelectOption>
            ))}
            <NativeSelectOption value={NO_PROJECT}>No project</NativeSelectOption>
          </NativeSelect>
        </div>
      )}
      {shape.failed && (
        // A kind that couldn't be read now: the other, or the last good answer, stays under it.
        <div className={`pb-4 ${phone ? "px-4" : ""}`}>
          <Banner
            tone="critical"
            size="compact"
            title={failedTitle(lists)}
            action={
              <Button variant="ghost" size="sm" onClick={retry}>
                Try again
              </Button>
            }
          />
        </div>
      )}
      {shape.loading ? (
        <div className={`flex flex-col gap-5 py-5 ${phone ? "px-4" : ""}`}>
          {Array.from({ length: 5 }, (_, n) => (
            <Skeleton key={n} variant="row" />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {nothingMatches && <p className={`type-body text-text-secondary ${phone ? "px-4" : ""}`}>Nothing here matches.</p>}
          {KINDS.map(({ kind, heading }, at) => {
            const items = filtered[at]!;
            if (!items.length) return null;
            return (
              <section key={kind} aria-label={heading} className="flex flex-col">
                <SectionHeader title={heading} count={lists[kind].more ? `${count(items.length)}+` : count(items.length)} level={2} inset={phone} />
                <div role="list" aria-label={heading}>
                  {items.map((item) => (
                    <DocRow key={item.id} doc={item} project={item.projectId ? projectNames.get(item.projectId) : null} selected={split && item.id === openId} href={docPath(item.id)} />
                  ))}
                </div>
                {lists[kind].more && moreButton(kind, heading)}
              </section>
            );
          })}
          {pages.length > 0 && (
            <section aria-label="Pages" className="flex flex-col">
              <SectionHeader title="Pages" count={lists.pages.more ? `${count(pages.length)}+` : count(pages.length)} level={2} inset={phone} />
              <div role="list" aria-label="Pages">
                {pages.map((page) => (
                  <ListRow
                    key={`${page.sessionId}:${page.seq}.${page.n}`}
                    role="listitem"
                    data-page={`${page.seq}.${page.n}`}
                    metaStyle="plain"
                    href={sessionPath(page.sessionId, { kind: "page", seq: page.seq, n: page.n })}
                    title={page.title}
                    meta={metaLine(tagOf(page.projectId), page.sessionTitle ?? UNTITLED, counted(page.lines, "line"), <When at={page.createdAt} />)}
                  />
                ))}
              </div>
              {lists.pages.more && moreButton("page", "Pages")}
            </section>
          )}
          {changes.length > 0 && (
            <section aria-label="Changes" className="flex flex-col">
              <SectionHeader title="Changes" count={cappedCount(changes.length, TASKS_CAP)} level={2} inset={phone} />
              <div role="list" aria-label="Changes">
                {changes.map((task) => (
                  <ListRow
                    key={task.id}
                    role="listitem"
                    data-change={task.id}
                    metaStyle="plain"
                    href={taskReviewPath(task.id)}
                    title={task.title}
                    meta={metaLine(tagOf(task.projectId), changeState(task), <When at={task.updatedAt} />)}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </section>
  );
}
