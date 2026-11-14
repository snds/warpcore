import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
} from "@unicron/ui";
import { isFiltered, type ListView } from "./list-view";

const ALL_PROJECTS = "\u0000all";

/** Sort, group and filter, kept together behind one button so the list stays the main thing. */
export function ListViewMenu({ view, projects, hasWork, onChange }: { view: ListView; projects: string[]; hasWork: boolean; onChange: (view: ListView) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant={isFiltered(view) ? "secondary" : "ghost"} size="icon" aria-label={isFiltered(view) ? "Sort and filter, filtered" : "Sort and filter"} />}>
        <Icon name="settings--adjust" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" width="auto">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Sort by</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={view.sort} onValueChange={(sort: ListView["sort"]) => onChange({ ...view, sort })}>
            <DropdownMenuRadioItem value="recent">Recent</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="name">Name</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Group by</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={view.group} onValueChange={(group: ListView["group"]) => onChange({ ...view, group })}>
            <DropdownMenuRadioItem value="date">Date</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="project">Project</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="none">None</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        {hasWork && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Show</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={view.partition} onValueChange={(partition: ListView["partition"]) => onChange({ ...view, partition })}>
                <DropdownMenuRadioItem value="all">Everything</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="personal">Personal</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="work">Work</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </>
        )}
        {projects.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Project</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={view.project ?? ALL_PROJECTS} onValueChange={(project: string) => onChange({ ...view, project: project === ALL_PROJECTS ? null : project })}>
                <DropdownMenuRadioItem value={ALL_PROJECTS}>All projects</DropdownMenuRadioItem>
                {projects.map((project) => (
                  <DropdownMenuRadioItem key={project} value={project}>
                    {project}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem checked={view.archived} onCheckedChange={(archived: boolean) => onChange({ ...view, archived })}>
          Archived only
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
