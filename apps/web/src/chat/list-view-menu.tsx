import {
  AdaptiveMenu,
  AdaptiveMenuCheckboxItem,
  AdaptiveMenuRadioGroup,
  AdaptiveMenuRadioItem,
  AdaptiveMenuSeparator,
  FloatButton,
} from "@unicron/ui";
import { isFiltered, type ListView } from "./list-view";

const ALL_PROJECTS = "\u0000all";

/**
 * View options (Warpcore U-06): sort, group and filter, behind one `filter` button so the list stays the
 * main thing. A menu on a desktop, a sheet on a phone. While a filter is on, the button carries a square
 * mark, and its name says so. Show offers Work only once a work chat exists; Project only once a project does.
 */
export function ListViewMenu({ view, projects, hasWork, onChange, size = "m" }: { view: ListView; projects: string[]; hasWork: boolean; onChange: (view: ListView) => void; size?: "m" | "l" }) {
  const filtered = isFiltered(view);
  return (
    <AdaptiveMenu
      title="View options"
      align="end"
      height="full"
      trigger={<FloatButton size={size} icon="filter" label="View options" mark={filtered ? { square: true, label: "filtered" } : undefined} />}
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
