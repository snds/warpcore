import { useEffect, useMemo, useState } from "react";
import { Badge, Command, CommandGroup, CommandInput, CommandItem, CommandList, Icon } from "@unicron/ui";
import type { Project } from "@warpcore/contracts";
import { WorkspaceProjectsResponse, type WorkspaceProject } from "@warpcore/contracts/this-computer";
import { onThisComputer, projectMark } from "../shell/projects";
import { useViewer } from "../shell/status";
import { apiRequest } from "./api";

/** The project chip's list: New project, no project, the person's own, then the ones found in their workspace. Typing narrows them. */
export function ProjectList({
  projects,
  value,
  busy,
  onPick,
  onAdd,
  onNew,
}: {
  projects: readonly Project[];
  value: string | null;
  busy: boolean;
  onPick: (project: Project | null) => void;
  onAdd: (found: WorkspaceProject) => void;
  onNew: (name: string) => void;
}) {
  const [query, setQuery] = useState("");
  const found = useFoundProjects();
  const words = query.trim().toLowerCase();
  const has = (name: string) => !words || name.toLowerCase().includes(words);
  const mine = projects.filter((p) => has(p.name));
  const others = useMemo(() => [...found].sort((a, b) => a.name.localeCompare(b.name)), [found]).filter((p) => has(p.name));
  // Typed in full, it's there to pick; anything else can be made with that name.
  const exact = [...projects, ...found].some((p) => p.name.toLowerCase() === words);
  return (
    // Filtered here, not by the command list, so New project and No project stay first.
    <Command label="Project" shouldFilter={false} aria-busy={busy || undefined}>
      <CommandInput aria-label="Find a project" placeholder="Find a project" value={query} onValueChange={setQuery} />
      <CommandList>
        <CommandGroup>
          {!exact && (
            <CommandItem value="new" onSelect={() => onNew(query.trim())}>
              <Icon name="add" />
              <span className="min-w-0 flex-1 truncate">{words ? `New project “${query.trim()}”` : "New project"}</span>
            </CommandItem>
          )}
          {!words && (
            <CommandItem value="none" onSelect={() => onPick(null)} aria-current={value === null ? "true" : undefined}>
              <Icon name="close--outline" />
              <span className="min-w-0 flex-1 truncate">No project</span>
              {value === null && <Icon name="checkmark" size="sm" />}
            </CommandItem>
          )}
        </CommandGroup>
        {mine.length > 0 && (
          <CommandGroup heading="Your projects">
            {mine.map((p) => (
              <CommandItem key={p.id} value={p.id} onSelect={() => onPick(p)} aria-current={p.id === value ? "true" : undefined}>
                <Icon name={projectMark(p).icon} />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                {p.id === value && <Icon name="checkmark" size="sm" />}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {others.length > 0 && (
          <CommandGroup heading="Add from your workspace">
            {others.map((p) => (
              <CommandItem key={p.folder} value={`found ${p.folder}`} disabled={busy} onSelect={() => onAdd(p)}>
                <Icon name={p.repo ? "git--repo" : "folder"} />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                {p.work && <Badge>Work</Badge>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}

/** The workspace's projects that aren't in Warpcore yet. Only the desktop app can look; elsewhere there are none. */
function useFoundProjects(): WorkspaceProject[] {
  const here = onThisComputer(useViewer());
  const [found, setFound] = useState<WorkspaceProject[]>([]);
  useEffect(() => {
    if (!here) return;
    let live = true;
    apiRequest(WorkspaceProjectsResponse, "/this-computer/projects").then(
      (r) => live && setFound(r.projects),
      // The person's own projects are still there to pick.
      () => {},
    );
    return () => void (live = false);
  }, [here]);
  return found;
}
