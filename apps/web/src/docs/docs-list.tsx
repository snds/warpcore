import { createContext, useCallback, useEffect, useRef, useState } from "react";
import { AppFramePageHead, Banner, Button, EmptyState, FloatButton, SectionHeader, Skeleton, useAppFrame } from "@unicron/ui";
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

/** `Docs · 41`, with a plus when either read came back at its cap. */
export const docsOverline = (total: number, capped: boolean) => `Docs · ${count(total)}${capped ? "+" : ""}`;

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

  // A phone pulls to fetch again; Check again is the same, without the gesture (decisions §8). A phone has no
  // sidebar to make a doc from, so New doc stands in the head beside it (Warpcore canvas, Phone).
  const checkAgain = phone ? (
    <Button variant="ghost" size="sm" loading={refresh.checking} onClick={() => void refresh.checkAgain()}>
      Check again
    </Button>
  ) : undefined;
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
      <section aria-label="Docs" className="flex flex-col pb-6">
        <AppFramePageHead overline={docsOverline(0, false)} title="Docs" actions={checkAgain} />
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
      <section aria-label="Docs">
        <EmptyState tone="critical" overline="Docs" title="Docs couldn't be loaded." body="Check your connection and try again." actionLabel="Try again" onAction={retry} />
      </section>
    );

  return (
    <section aria-label="Docs" aria-busy={shape.loading || undefined} className="flex flex-col pb-6">
      <AppFramePageHead overline={shape.loading ? "Docs · Loading" : docsOverline(shape.total, shape.capped)} title="Docs" actions={headActions} />
      {shape.failed && (
        // A kind that couldn't be read now: the other, or the last good answer, stays under it.
        <div className={`pb-4 ${phone ? "px-4" : ""}`}>
          <Banner
            tone="critical"
            size="compact"
            title={lists.canvas.failed && lists.note.failed ? "Docs couldn't be loaded." : lists.canvas.failed ? "Canvases couldn't be loaded." : "Notes couldn't be loaded."}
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
          {KINDS.map(({ kind, heading }) => {
            const items = lists[kind].items;
            if (!items?.length) return null;
            const capped = items.length >= DOCS_CAP;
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
