import { useMemo, useState } from "react";
import { AdaptivePopover, FilterChip, FilterChipGroup, Icon, IconButton, ListRow, SearchField, useAppFrame } from "@unicron/ui";
import { isTaskEnded, type Project, type TaskView } from "@warpcore/contracts";

/** "All projects", or one project's id. */
export const ALL_PROJECTS = "all";

/** How many projects stand as chips before the rest go behind "N more" (Warpcore canvas, Board). */
export const CHIPS_SHOWN = 3;
/** A phone's row has room for two beside All projects and "N more": a third was cut at the edge (visual QA, gap T4). */
export const PHONE_CHIPS_SHOWN = 2;

const PINNED_KEY = "warpcore.board.pinned";

/** The projects pinned on this device. Storage can be missing or refuse, so a failed read pins none. */
function readPinned(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PINNED_KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function writePinned(ids: string[]) {
  try {
    localStorage.setItem(PINNED_KEY, JSON.stringify(ids));
  } catch {
    // Pins last for this visit only.
  }
}

/** Each project's open tasks and the ones that wait on the person, by project id. */
export function openByProject(tasks: readonly Pick<TaskView, "projectId" | "state">[]) {
  const by = new Map<string, { open: number; waiting: number }>();
  for (const task of tasks) {
    if (!task.projectId || isTaskEnded(task.state)) continue;
    const now = by.get(task.projectId) ?? { open: 0, waiting: 0 };
    now.open += 1;
    if (task.state === "needs_you") now.waiting += 1;
    by.set(task.projectId, now);
  }
  return by;
}

/**
 * Pinned, then most active: what waits on the person, then what's open, then the sidebar's own
 * order (`projects` comes most recently active first). The sort is stable, so ties keep that order.
 */
export function chipOrder(projects: readonly Project[], counts: ReturnType<typeof openByProject>, pinned: readonly string[]): Project[] {
  const of = (p: Project) => counts.get(p.id) ?? { open: 0, waiting: 0 };
  return [...projects].sort(
    (a, b) => Number(pinned.includes(b.id)) - Number(pinned.includes(a.id)) || of(b).waiting - of(a).waiting || of(b).open - of(a).open,
  );
}

/** `3 open`, or `Quiet`. */
export const openWords = (open: number) => (open > 0 ? `${open} open` : "Quiet");

/**
 * The Board's project chips (Warpcore canvas, Board): All projects, then pinned projects and the
 * most active, up to three, each with how many of its tasks wait on the person. The rest are behind
 * "N more": a search, and every project with a pin. Pinned projects always stand as chips. A chosen
 * project from behind "N more" stands as a chip too, so the one that's on is always in sight.
 */
export function ProjectChips({ projects, tasks, value, onValueChange }: { projects: readonly Project[]; tasks: readonly TaskView[]; value: string; onValueChange: (value: string) => void }) {
  const [pinned, setPinned] = useState<string[]>(readPinned);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const counts = useMemo(() => openByProject(tasks), [tasks]);
  const ordered = useMemo(() => chipOrder(projects, counts, pinned), [projects, counts, pinned]);

  const { phone } = useAppFrame();
  const shown = phone ? PHONE_CHIPS_SHOWN : CHIPS_SHOWN;
  const standing = ordered.filter((p, at) => at < shown || pinned.includes(p.id) || p.id === value);
  const rest = ordered.length - standing.length;
  const found = ordered.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()));

  const pin = (id: string) => {
    const next = pinned.includes(id) ? pinned.filter((p) => p !== id) : [...pinned, id];
    setPinned(next);
    writePinned(next);
  };
  const choose = (id: string) => {
    onValueChange(id);
    setOpen(false);
    setQuery("");
  };

  const more =
    rest > 0 || pinned.length > 0 ? (
      <AdaptivePopover
        open={open}
        onOpenChange={setOpen}
        title="Projects"
        overline="Pinned, then most active"
        trigger={
          <FilterChip kind="trigger" aria-label={rest > 0 ? `${rest} more projects` : "All projects"}>
            {rest > 0 ? `${rest} more` : "More"}
          </FilterChip>
        }
      >
        <div className="flex flex-col gap-2">
          <SearchField aria-label="Find a project" placeholder="Find a project" value={query} onValueChange={setQuery} />
          <div role="list" aria-label="Projects">
            {found.map((p) => {
              const on = pinned.includes(p.id);
              return (
                <ListRow
                  key={p.id}
                  role="listitem"
                  size="compact"
                  metaStyle="plain"
                  data-project={p.id}
                  selected={p.id === value}
                  onClick={() => choose(p.id)}
                  leading={<Icon name={p.id === value ? "checkmark" : "folder"} />}
                  title={p.name}
                  meta={openWords(counts.get(p.id)?.open ?? 0)}
                  action={<IconButton size="icon-sm" icon={on ? "pin--filled" : "pin"} label={on ? `Unpin ${p.name}` : `Pin ${p.name}`} aria-pressed={on} onClick={() => pin(p.id)} />}
                />
              );
            })}
          </div>
          <p className="type-meta text-muted-foreground">Pinned projects always show as chips.</p>
        </div>
      </AdaptivePopover>
    ) : undefined;

  return (
    <FilterChipGroup scroll label="Project" value={value} onValueChange={onValueChange} action={more}>
      <FilterChip value={ALL_PROJECTS}>All projects</FilterChip>
      {standing.map((p) => {
        const waiting = counts.get(p.id)?.waiting ?? 0;
        return (
          <FilterChip key={p.id} value={p.id} keepCase count={waiting > 0 ? waiting : undefined}>
            {p.name}
          </FilterChip>
        );
      })}
    </FilterChipGroup>
  );
}
