import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppFramePageHead, Banner, Button, EmptyState, FilterChip, FilterChipGroup, FloatButton, NativeSelect, NativeSelectOption, SearchField, SectionHeader, Skeleton, useAppFrame } from "@unicron/ui";
import type { DocKind, LibraryItem } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { docPath } from "../chat/route";
import { useOpenCreate } from "../shell/create";
import { cappedCount, count } from "../shell/format";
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

/** One kind's read: its docs, newest edit first, or null before the first answer; and whether the last read failed. */
type Read = { items: LibraryItem[] | null; failed: boolean };
export type DocsLists = Record<DocKind, Read> & { load: () => Promise<void> };

const newestFirst = (items: LibraryItem[]) => [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

/**
 * The two reads Docs makes, `GET /api/docs?kind=canvas` and `?kind=note`, so each kind gets its own
 * newest 100. A read that fails keeps the last good answer, and says it failed.
 */
export function useDocsLists(): DocsLists {
  const [reads, setReads] = useState<Record<DocKind, Read>>({ canvas: { items: null, failed: false }, note: { items: null, failed: false } });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(
    () =>
      Promise.all(
        KINDS.map(({ kind }) =>
          api.library({ kind }).then(
            (items) => {
              if (alive.current) setReads((now) => ({ ...now, [kind]: { items: newestFirst(items), failed: false } }));
            },
            (err: unknown) => {
              // A 401 is the shell's to say, once, as the sign-in banner (Warpcore U-04): the list keeps what it had.
              if (err instanceof ApiFailure && err.status === 401) return;
              if (alive.current) setReads((now) => ({ ...now, [kind]: { ...now[kind], failed: true } }));
            },
          ),
        ),
      ).then(() => undefined),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  return { ...reads, load };
}

/** What the lists hold, as the page says it: nothing yet, nothing at all, or some. */
export function docsShape(lists: Pick<DocsLists, DocKind>) {
  const reads = KINDS.map(({ kind }) => lists[kind]);
  const answered = reads.filter((r) => r.items !== null);
  const total = answered.reduce((n, r) => n + r.items!.length, 0);
  const failed = reads.some((r) => r.failed);
  const waiting = reads.some((r) => r.items === null && !r.failed);
  return {
    loading: waiting && answered.length === 0 && !failed,
    /** Nothing could be read, and nothing was read before. */
    unreadable: failed && answered.length === 0 && !waiting,
    /** Both kinds answered, with nothing in either. */
    empty: !failed && !waiting && total === 0,
    failed,
    total,
    capped: reads.some((r) => (r.items?.length ?? 0) >= DOCS_CAP),
  };
}

/** `Library · 41`, with a plus when either read came back at its cap. */
export const docsOverline = (total: number, capped: boolean) => `Library · ${count(total)}${capped ? "+" : ""}`;

const ALL = "all";
const NO_PROJECT = "none";
type Shown = typeof ALL | DocKind;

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
  const filtered = KINDS.map(({ kind: of }) => libraryFilter(lists[of].items ?? [], { kind, project, words, named: projectNames }, of));
  const nothingMatches = filtered.every((items) => items.length === 0);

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
            {KINDS.map(({ kind: of, heading }) => (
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
            title={lists.canvas.failed && lists.note.failed ? "The Library couldn't be loaded." : lists.canvas.failed ? "Canvases couldn't be loaded." : "Notes couldn't be loaded."}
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
            const capped = (lists[kind].items?.length ?? 0) >= DOCS_CAP;
            return (
              <section key={kind} aria-label={heading} className="flex flex-col">
                <SectionHeader title={heading} count={cappedCount(items.length, DOCS_CAP)} level={2} inset={phone} />
                <div role="list" aria-label={heading}>
                  {items.map((item) => (
                    <DocRow key={item.id} doc={item} project={item.projectId ? projectNames.get(item.projectId) : null} selected={split && item.id === openId} href={docPath(item.id)} />
                  ))}
                </div>
                {capped && <p className={`type-meta text-muted-foreground pt-3 ${phone ? "px-4" : ""}`}>Showing the newest {DOCS_CAP}. Search finds older ones.</p>}
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}
