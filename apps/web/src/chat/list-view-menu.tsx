import {
  AdaptiveMenu,
  AdaptiveMenuCheckboxItem,
  AdaptiveMenuRadioGroup,
  AdaptiveMenuRadioItem,
  AdaptiveMenuSeparator,
  IconButton,
} from "@unicron/ui";
import { isFiltered, type ListView } from "./list-view";

const ALL_PROJECTS = "\u0000all";

/**
 * View options (Warpcore U-06): sort, group and filter, behind one `filter` button so the list stays the
 * main thing. A menu on a desktop, a sheet on a phone. While a filter is on, the button keeps the selected
 * fill, and its name says so. Show offers Work only once a work chat exists; Project only once a project does.
 */
export function ListViewMenu({ view, projects, hasWork, onChange }: { view: ListView; projects: string[]; hasWork: boolean; onChange: (view: ListView) => void }) {
  const filtered = isFiltered(view);
  return (
    <AdaptiveMenu
      title="View options"
      align="end"
      height="full"
      // A ghost icon the height of the head's other buttons, inset from the bar's edges (Sean, 2026-11-29: the round
      // 44px button ran edge to edge in the bar). While a filter is on it keeps the selected fill, and says so.
      trigger={<IconButton size="icon-sm" icon="filter" label={filtered ? "View options, filtered" : "View options"} className={filtered ? "bg-surface-selected" : undefined} />}
    >
      <AdaptiveMenuRadioGroup label="Sort by" value={view.sort} onValueChange={(sort) => onChange({ ...view, sort: sort === "name" ? "name" : "recent" })}>
        <AdaptiveMenuRadioItem value="recent">Recent</AdaptiveMenuRadioItem>
        <AdaptiveMenuRadioItem value="name">Name</AdaptiveMenuRadioItem>
      </AdaptiveMenuRadioGroup>
      <AdaptiveMenuSeparator />
      <AdaptiveMenuRadioGroup label="Group by" value={view.group} onValueChange={(group) => onChange({ ...view, group: group === "project" || group === "none" ? group : "date" })}>
        <AdaptiveMenuRadioItem value="date">Date</AdaptiveMenuRadioItem>
        <AdaptiveMenuRadioItem value="project">Project</AdaptiveMenuRadioItem>
        <AdaptiveMenuRadioItem value="none">None</AdaptiveMenuRadioItem>
      </AdaptiveMenuRadioGroup>
      <AdaptiveMenuSeparator />
      <AdaptiveMenuRadioGroup label="Show" value={view.partition} onValueChange={(partition) => onChange({ ...view, partition: partition === "personal" || partition === "work" ? partition : "all" })}>
        <AdaptiveMenuRadioItem value="all">Everything</AdaptiveMenuRadioItem>
        <AdaptiveMenuRadioItem value="personal">Personal</AdaptiveMenuRadioItem>
        {hasWork && <AdaptiveMenuRadioItem value="work">Work</AdaptiveMenuRadioItem>}
      </AdaptiveMenuRadioGroup>
      {projects.length > 0 && (
        <>
          <AdaptiveMenuSeparator />
          <AdaptiveMenuRadioGroup label="Project" value={view.project ?? ALL_PROJECTS} onValueChange={(project) => onChange({ ...view, project: project === ALL_PROJECTS ? null : project })}>
            <AdaptiveMenuRadioItem value={ALL_PROJECTS}>All projects</AdaptiveMenuRadioItem>
            {projects.map((project) => (
              <AdaptiveMenuRadioItem key={project} value={project}>
                {project}
              </AdaptiveMenuRadioItem>
            ))}
          </AdaptiveMenuRadioGroup>
        </>
      )}
      <AdaptiveMenuSeparator />
      <AdaptiveMenuCheckboxItem checked={view.archived} onCheckedChange={(archived) => onChange({ ...view, archived })}>
        Archived only
      </AdaptiveMenuCheckboxItem>
    </AdaptiveMenu>
  );
}
