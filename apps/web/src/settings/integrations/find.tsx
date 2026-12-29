import { useEffect, useState } from "react";
import { AdaptiveDialog, Badge, Button, EmptyState, FilterChip, FilterChipGroup, FloatButton, Icon, Item, ItemContent, ItemFooter, ItemMedia, ItemTitle, SearchField, SegmentedToggle, SegmentedToggleItem, Skeleton, useAppFrame } from "@unicron/ui";
import { ListingFrom, ListingKind, type GalleryResponse, type Listing } from "@warpcore/contracts/integrations";
import { INTEGRATION_APPROVALS, settingsPath } from "../../chat/route";
import { navigate } from "../../shell/navigation";
import { wordsFor } from "../models/words";
import { AddIntegration } from "./add";
import { useApprovals } from "./approvals";
import { Choice, LastUpdated, notReady, Page, Tile } from "./shared";
import { loadedIntegrations, readGallery, refreshGallery, useIntegrations } from "./store";
import { againWords, GOOD_FOR, isGoodFor, licensed, linkFrom, LISTING_KINDS, outWords, shortCount, shortLocation, SOURCES, whyWords, type GoodFor } from "./words";

const DAY = 86_400_000;
const PERIODS = { month: { label: "Month", days: 31 }, half: { label: "6 months", days: 183 }, year: { label: "Year", days: 366 } } as const;
type Period = keyof typeof PERIODS;
type Sort = "best" | "stars" | "downloads" | "new";
type List = "new" | "top";
type Show = "approved" | "everything";
type Filters = { show: Show; kind: ListingKind | "all"; from: ListingFrom | "any"; good: GoodFor | "any"; license: "any" | "licensed"; sort: Sort; period: Period | "any" };
const START: Filters = { show: "approved", kind: "all", from: "any", good: "any", license: "any", sort: "best", period: "any" };

const KINDS = { all: "All", ...Object.fromEntries(ListingKind.options.map((k) => [k, LISTING_KINDS[k].many])) } as Record<Filters["kind"], string>;
const FROM = { any: "Any source", ...SOURCES } as Record<Filters["from"], string>;
const GOOD = { any: "Good for anything", ...Object.fromEntries(Object.entries(GOOD_FOR).map(([k, v]) => [k, `Good for ${v.label.toLowerCase()}`])) } as Record<Filters["good"], string>;
const SHOW: Record<Show, string> = { approved: "Approved", everything: "Everything" };
const SHOW_DOES: Partial<Record<Show, string>> = { everything: "Includes sources that have not been evaluated for security" };
const LICENSE: Record<Filters["license"], string> = { any: "Any license", licensed: "Has a license" };
/** A search comes closest name first; the lists come best known first. Either way that's `best`, the order they arrive in. */
const SORTS = { lists: { best: "Most starred", downloads: "Most downloaded", new: "Newest" }, results: { best: "Best match", stars: "Most starred", downloads: "Most downloaded", new: "Newest" } };
const PERIOD = { any: "Any time", ...Object.fromEntries(Object.entries(PERIODS).map(([k, v]) => [k, v.label])) } as Record<Filters["period"], string>;

/** How many a shelf shows before See all, and a grid before Show more. */
const SHELF = 3;
const PAGE = 30;
const SEARCH_WAIT_MS = 400;

const madeAt = (l: Listing) => (l.created ? Date.parse(l.created) : 0);
const by: Record<Sort, (a: Listing, b: Listing) => number> = {
  best: () => 0,
  stars: (a, b) => (b.stars ?? 0) - (a.stars ?? 0),
  downloads: (a, b) => (b.downloads ?? 0) - (a.downloads ?? 0),
  new: (a, b) => madeAt(b) - madeAt(a),
};
export function filtered(all: readonly Listing[], f: Filters, now = Date.now()): Listing[] {
  const since = f.period === "any" ? 0 : now - PERIODS[f.period].days * DAY;
  return all
    // An engine from before approvals says nothing about them, so nothing is held back.
    .filter((l) => f.show === "everything" || l.approved !== null)
    .filter((l) => (f.kind === "all" || l.kinds.includes(f.kind)) && (f.from === "any" || l.from.includes(f.from)) && (f.good === "any" || isGoodFor(l, f.good)) && (f.license === "any" || licensed(l.licence)) && madeAt(l) >= since)
    .sort(by[f.sort]);
}

/** One listing. The whole card opens it. */
function Entry({ l, metric, onOpen }: { l: Listing; metric: Sort; onOpen: (l: Listing) => void }) {
  const out = outWords(l.out);
  const made = l.created && new Date(l.created).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const number =
    metric === "new" && made
      ? { icon: "time" as const, words: made, says: `Made ${made}` }
      : l.stars !== undefined && metric !== "downloads"
        ? { icon: "star" as const, words: shortCount(l.stars), says: `${shortCount(l.stars)} stars` }
        : l.downloads !== undefined
          ? { icon: "download" as const, words: shortCount(l.downloads), says: `${shortCount(l.downloads)} downloads a week` }
          : null;
  return (
    <li className="flex min-w-0">
      <Item variant="outline" data-listing={l.id} render={<button type="button" onClick={() => onOpen(l)} />}>
        <ItemMedia>
          <Tile name={l.name} />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>{l.name}</ItemTitle>
          <span className="type-caption truncate text-text-secondary">{shortLocation(l.location)}</span>
        </ItemContent>
        <span className="min-h-10 basis-full type-caption text-text-secondary">
          <span className="line-clamp-2">{l.description}</span>
        </span>
        <ItemFooter>
          <span className="flex flex-wrap items-center gap-x-3 type-caption text-text-secondary">
            {l.kinds.map((k) => (
              <span key={k} className="flex items-center gap-1">
                <Icon name={LISTING_KINDS[k].icon} />
                {LISTING_KINDS[k].one}
              </span>
            ))}
          </span>
          <span className="flex items-center gap-1 type-caption text-text-secondary">
            {l.added ? (
              <>
                <Icon name="checkmark" />
                Added
              </>
            ) : out ? (
              <>
                <Icon name="warning--alt" />
                {out}
              </>
            ) : l.approved === null ? (
              <Badge>
                <Icon name="time" />
                Not reviewed
              </Badge>
            ) : number ? (
              <>
                <Icon name={number.icon} />
                <span aria-hidden>{number.words}</span>
                <span className="sr-only">{number.says}</span>
              </>
            ) : null}
          </span>
        </ItemFooter>
      </Item>
    </li>
  );
}

function Cards({ label, list, metric, onOpen }: { label: string; list: Listing[]; metric: Sort; onOpen: (l: Listing) => void }) {
  return (
    <ul role="list" aria-label={label} className="grid grid-cols-1 gap-3 @md:grid-cols-2 @2xl:grid-cols-3">
      {list.map((l) => (
        <Entry key={l.id} l={l} metric={metric} onOpen={onOpen} />
      ))}
    </ul>
  );
}

function Shelf({ title, list, metric, onOpen, onAll }: { title: string; list: Listing[]; metric: Sort; onOpen: (l: Listing) => void; onAll: () => void }) {
  if (list.length === 0) return null;
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="type-label text-text-body">{title}</h2>
        {list.length > SHELF && (
          <Button size="sm" variant="ghost" aria-label={`See all, ${title}`} onClick={onAll}>
            See all
          </Button>
        )}
      </div>
      <Cards label={title} list={list.slice(0, SHELF)} metric={metric} onOpen={onOpen} />
    </section>
  );
}

/** The filters as a phone has them: one sheet, kept until Show results. */
function ListFilters({ value, sorts, approvals, onClose, onChange }: { value: Filters; sorts: Partial<Record<Sort, string>>; approvals: boolean; onClose: () => void; onChange: (next: Filters) => void }) {
  const [draft, setDraft] = useState(value);
  const line = <K extends keyof Filters>(key: K, title: string, words: Record<string, string>, does?: Record<string, string>) => (
    <div className="flex min-h-11 items-center justify-between gap-4 type-ui text-text-body">
      {title}
      <Choice label={title} value={draft[key] as string} words={words} does={does} onChange={(next) => setDraft({ ...draft, [key]: next })} />
    </div>
  );
  return (
    <AdaptiveDialog
      open
      title="Filters"
      onOpenChange={(open) => !open && onClose()}
      footer={
        <>
          <Button variant="secondary" onClick={() => setDraft(START)}>
            Reset
          </Button>
          <Button onClick={() => onChange(draft)}>Show results</Button>
        </>
      }
    >
      <div className="flex flex-col">
        {approvals && line("show", "Show", SHOW, SHOW_DOES)}
        {line("from", "Source", FROM)}
        {line("kind", "Kind", KINDS)}
        {line("good", "Good for", GOOD)}
        {line("period", "New in", PERIOD)}
        {line("license", "License", LICENSE)}
        {line("sort", "Sort by", sorts)}
      </div>
    </AdaptiveDialog>
  );
}

/** Ready-made lists of what can be added, a search over every source, and a place to paste a link (canvas "Finding integrations"). */
export function FindLists({ onFilters, filtersOpen = false }: { onFilters?: (open: boolean) => void; filtersOpen?: boolean }) {
  const { phone } = useAppFrame();
  const [gallery, setGallery] = useState<GalleryResponse | null>(null);
  const [results, setResults] = useState<GalleryResponse | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [words, setWords] = useState("");
  const [filters, setFilters] = useState<Filters>(START);
  const [list, setList] = useState<List | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [adding, setAdding] = useState<{ location: string; name: string; approved?: string } | null>(null);
  const text = words.trim();
  const link = linkFrom(text);
  const sorts: Partial<Record<Sort, string>> = text ? SORTS.results : SORTS.lists;
  // The lists have no "stars" of their own: that is how they come.
  const current = filters.sort in sorts ? filters : { ...filters, sort: "best" as const };

  const refresh = async () => {
    setBusy(true);
    setProblem(null);
    try {
      setGallery(await refreshGallery());
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };
  const read = async () => {
    setProblem(null);
    try {
      const now = await readGallery();
      setGallery(now);
      if (now.stale) void refresh();
    } catch (err) {
      setProblem(wordsFor(err));
    }
  };
  useEffect(() => void read(), []);
  // Words are looked for once typing rests; a link waits for Enter, or its button.
  useEffect(() => {
    setResults(null);
    if (!text || link) return;
    let live = true;
    const timer = setTimeout(() => {
      readGallery(text).then(
        (r) => live && setResults(r),
        (err: unknown) => live && setProblem(wordsFor(err)),
      );
    }, SEARCH_WAIT_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [text, link]);

  const open = (l: Listing) => {
    const mine = l.added && loadedIntegrations().find((i) => i.location && shortLocation(i.location).toLowerCase() === shortLocation(l.location).toLowerCase());
    if (mine) navigate(settingsPath("integrations", mine.id));
    else setAdding({ location: l.location, name: l.name, approved: l.approved?.commit });
  };
  const all = gallery?.listings ?? [];
  const waiting = useApprovals().data?.waiting.length ?? 0;
  const approvals = [...all, ...(results?.listings ?? [])].some((l) => l.approved !== undefined);
  /** Only approved ones are on the screen. */
  const held = approvals && current.show === "approved";
  const lookIn = (at: string) => setAdding({ location: at, name: shortLocation(at), approved: all.find((l) => shortLocation(l.location).toLowerCase() === shortLocation(at).toLowerCase())?.approved?.commit });
  const everything = () => change({ show: "everything" });
  const failures = (gallery?.sources ?? []).flatMap((s) => (s.failed ? [{ name: SOURCES[s.id], why: whyWords(s.id, s.failed), again: againWords(s.failed) }] : []));
  const change = (next: Partial<Filters>) => {
    setFilters({ ...filters, ...next });
    setShown(PAGE);
  };
  const seeAll = (which: List) => {
    setList(which);
    change(which === "new" ? { period: "month", sort: "new" } : { period: "any", sort: "best" });
  };
  const narrowed = list !== null || (Object.keys(START) as (keyof Filters)[]).some((k) => k !== "kind" && k !== "show" && current[k] !== START[k]);
  const clear = () => {
    setFilters({ ...START, show: filters.show });
    setList(null);
  };

  const nothing = () => {
    if (busy || (!gallery && !problem))
      return (
        <div role="status" aria-label="Loading integrations" className="flex flex-col gap-3">
          <Skeleton variant="row" />
          <Skeleton variant="row" />
          <Skeleton variant="row" />
        </div>
      );
    if (!navigator.onLine) return <EmptyState icon="cloud--offline" title="You're offline" body="Will load when you're back online" />;
    const again = gallery?.sources.find((s) => s.failed)?.failed;
    return <EmptyState icon="warning--alt" title="Integrations failed to load" body={problem ?? (again ? againWords(again) : undefined)} actionLabel="Try again" onAction={() => void (gallery ? refresh() : read())} />;
  };
  const grid = (items: Listing[], label: string) =>
    items.length ? (
      <>
        <Cards label={label} list={items.slice(0, shown)} metric={filters.sort} onOpen={open} />
        {items.length > shown && (
          <div className="flex justify-center">
            <Button variant="secondary" onClick={() => setShown(shown + PAGE)}>
              Show more
            </Button>
          </div>
        )}
      </>
    ) : held ? (
      <EmptyState icon="search" title="No approved matches" actionLabel="Search everything" onAction={everything} />
    ) : (
      <EmptyState icon="search" title="Nothing matches" actionLabel={text ? "Clear search" : "Clear filters"} onAction={() => (text ? setWords("") : clear())} />
    );

  const body = () => {
    if (link)
      return (
        <div className="flex justify-center py-8">
          <Button onClick={() => lookIn(link)}>{`Look inside ${shortLocation(link)}`}</Button>
        </div>
      );
    if (text) {
      if (!results) return problem ? <EmptyState icon="warning--alt" title="Search failed" body={problem} /> : <Skeleton variant="row" />;
      return grid(filtered(results.listings, { ...filters, period: "any" }), "Results");
    }
    if (all.length === 0) return nothing();
    if (held && !all.some((l) => l.approved))
      return waiting ? (
        <EmptyState icon="security" title="Nothing approved yet" actionLabel={`Review ${waiting}`} onAction={() => navigate(settingsPath("integrations", INTEGRATION_APPROVALS))} />
      ) : (
        <EmptyState icon="security" title="Nothing approved yet" actionLabel="Search everything" onAction={everything} />
      );
    if (held) return grid(filtered(all, filters), "Approved");
    if (narrowed) return grid(filtered(all, filters), list === "new" ? "New" : "Integrations");
    const of = (f: Partial<Filters>) => filtered(all, { ...filters, ...f });
    return (
      <>
        <Shelf title="New this month" list={of({ period: "month", sort: "stars" })} metric="new" onOpen={open} onAll={() => seeAll("new")} />
        <Shelf title="Most starred" list={of({ sort: "stars" })} metric="stars" onOpen={open} onAll={() => seeAll("top")} />
      </>
    );
  };
  return (
    <div className="@container flex flex-col gap-5">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (link) lookIn(link);
        }}
      >
        <SearchField aria-label="Find integrations" placeholder="Search or paste a link" value={words} onValueChange={setWords} />
      </form>
      {!link && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {!phone && (
            <FilterChipGroup label="Kind" value={filters.kind} onValueChange={(kind) => change({ kind: kind as Filters["kind"] })}>
              {(Object.entries(KINDS) as [string, string][]).map(([k, label]) => (
                <FilterChip key={k} value={k}>
                  {label}
                </FilterChip>
              ))}
            </FilterChipGroup>
          )}
          <LastUpdated at={gallery?.updated} busy={busy} failures={failures} label="Check for new integrations" onRefresh={() => void refresh()} />
        </div>
      )}
      {!link && !phone && (approvals || narrowed || text) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            {approvals && <Choice start label="Show" value={filters.show} words={SHOW} does={SHOW_DOES} onChange={(show) => change({ show })} />}
            {list && !text && (
              <Button size="sm" variant="ghost" onClick={clear}>
                <Icon name="arrow--left" />
                All lists
              </Button>
            )}
            {list === "new" && !text && (
              <SegmentedToggle size="sm" aria-label="New in" value={filters.period} onValueChange={(period) => change({ period: period as Period })}>
                {(Object.keys(PERIODS) as Period[]).map((p) => (
                  <SegmentedToggleItem key={p} value={p}>
                    {PERIODS[p].label}
                  </SegmentedToggleItem>
                ))}
              </SegmentedToggle>
            )}
          </span>
          <span className="flex flex-wrap items-center gap-2">
            <Choice label="Good for" value={filters.good} words={GOOD} onChange={(good) => change({ good })} />
            <Choice label="Source" value={filters.from} words={FROM} onChange={(from) => change({ from })} />
            <Choice label="License" value={filters.license} words={LICENSE} onChange={(license) => change({ license })} />
            <Choice label="Sort by" value={current.sort} words={sorts} onChange={(sort) => change({ sort })} />
          </span>
        </div>
      )}
      {body()}
      {adding && <AddIntegration key={adding.location} {...adding} onClose={() => setAdding(null)} />}
      {filtersOpen && (
        <ListFilters
          value={current}
          sorts={sorts}
          approvals={approvals}
          onClose={() => onFilters?.(false)}
          onChange={(next) => {
            setFilters(next);
            setShown(PAGE);
            onFilters?.(false);
          }}
        />
      )}
    </div>
  );
}

export function FindPage() {
  const state = useIntegrations();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const waiting = notReady(state);
  return (
    <Page wide title="Find integrations" actions={waiting ? undefined : <FloatButton size="l" icon="filter" label="Filters" onClick={() => setFiltersOpen(true)} />}>
      <h1 className="sr-only">Find integrations</h1>
      {waiting ?? <FindLists filtersOpen={filtersOpen} onFilters={setFiltersOpen} />}
    </Page>
  );
}
