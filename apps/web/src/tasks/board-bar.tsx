import { AdaptiveMenu, AdaptiveMenuRadioGroup, AdaptiveMenuRadioItem, Button, FilterBar, FilterButton, FilterToken, Icon } from "@unicron/ui";
import type { Project } from "@warpcore/contracts";
import type { WorkSort } from "./work-groups";

/** "All projects", or one project's id. */
export const ALL_PROJECTS = "all";

const SORTS: Record<WorkSort, string> = { urgent: "Most urgent", recent: "Recent", name: "Name" };

/** The row over the Board: which project's work it shows, and how each group is sorted. Menus on a desktop, sheets on a phone. */
export function BoardBar({ projects, project, onProject, sort, onSort }: { projects: readonly Project[]; project: string; onProject: (project: string) => void; sort: WorkSort; onSort: (sort: WorkSort) => void }) {
  const filtered = project !== ALL_PROJECTS;
  return (
    // Out by the ghost buttons' own padding, so their words line up with the groups under them.
    <div className="-mx-3">
      <FilterBar label="Board">
        {projects.length > 0 && (
          <AdaptiveMenu title="Filter" align="start" trigger={<FilterButton count={filtered ? 1 : 0} />}>
            <AdaptiveMenuRadioGroup label="Project" value={project} onValueChange={onProject}>
              <AdaptiveMenuRadioItem value={ALL_PROJECTS}>All projects</AdaptiveMenuRadioItem>
              {projects.map((p) => (
                <AdaptiveMenuRadioItem key={p.id} value={p.id}>
                  {p.name}
                </AdaptiveMenuRadioItem>
              ))}
            </AdaptiveMenuRadioGroup>
          </AdaptiveMenu>
        )}
        {filtered && <FilterToken onRemove={() => onProject(ALL_PROJECTS)}>{projects.find((p) => p.id === project)?.name ?? "Project"}</FilterToken>}
        <div className="ms-auto">
          <AdaptiveMenu
            title="Sort by"
            align="end"
            trigger={
              <Button variant="ghost" size="sm" aria-label={`Sort by: ${SORTS[sort]}`}>
                {SORTS[sort]}
                <Icon name="chevron--down" data-icon="inline-end" />
              </Button>
            }
          >
            <AdaptiveMenuRadioGroup label="Sort by" value={sort} onValueChange={(next) => onSort(next as WorkSort)}>
              {(Object.keys(SORTS) as WorkSort[]).map((key) => (
                <AdaptiveMenuRadioItem key={key} value={key}>
                  {SORTS[key]}
                </AdaptiveMenuRadioItem>
              ))}
            </AdaptiveMenuRadioGroup>
          </AdaptiveMenu>
        </div>
      </FilterBar>
    </div>
  );
}
