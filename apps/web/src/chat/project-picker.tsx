import { lazy, Suspense, useState } from "react";
import { AdaptivePopover, FilterChip, Icon, Skeleton } from "@unicron/ui";
import { ProjectsResponse, type Project } from "@warpcore/contracts";
import { WorkspaceProjectsResponse, type WorkspaceProject } from "@warpcore/contracts/this-computer";
import { projectsChanged, useProjects } from "../shell/projects";
import { useToast } from "../shell/toasts";
import { apiRequest, wordsFor } from "./api";
import { useConversation } from "./conversation-state";

// Each loads when it is first asked for, not with the app.
const ProjectList = lazy(() => import("./project-list").then((m) => ({ default: m.ProjectList })));
const NewProjectDialog = lazy(() => import("../shell/new-project").then((m) => ({ default: m.NewProjectDialog })));

/**
 * Which project the chat is in: `No project`, or the project's name. Picking one files the open chat there, tasks
 * and docs with it; on a new chat it waits for the first message, which creates the chat in that project.
 *
 * The list also adds one (Sean, 2026-12-22): New project makes it, and on the desktop app the projects found in the
 * person's workspace are listed too. Either way the chat is in it at once.
 */
export function ProjectChip() {
  const { session, sessions, projectId, setProjectId, setPartition } = useConversation();
  const projects = useProjects(sessions);
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  /** New project, with the words that found nothing as its name. */
  const [making, setMaking] = useState<string | null>(null);
  const current = projects.find((p) => p.id === projectId) ?? null;

  const choose = (project: Project | null) => {
    setOpen(false);
    // A new chat in a work project is a work chat: its side can't change once it exists.
    if (!session && project?.partition === "work") setPartition("work");
    setProjectId(project?.id ?? null).catch((err: unknown) => toast("Couldn't change the project", { description: wordsFor(err) }));
  };

  const add = async (found: WorkspaceProject) => {
    if (adding) return;
    setAdding(true);
    try {
      await apiRequest(WorkspaceProjectsResponse, "/this-computer/projects", { folders: [found.folder] });
      const { projects: now } = await apiRequest(ProjectsResponse, "/projects");
      projectsChanged();
      const made = now.find((p) => p.name === found.name);
      if (made) choose(made);
    } catch (err) {
      toast(`Couldn't add ${found.name}`, { description: wordsFor(err) });
    } finally {
      setAdding(false);
    }
  };

  return (
    <>
      <AdaptivePopover
        open={open}
        onOpenChange={setOpen}
        title="Project"
        side="top"
        align="start"
        trigger={
          <FilterChip kind="button" keepCase={current !== null} data-project-chip="" aria-label={`Project: ${current?.name ?? "No project"}`}>
            <span className="inline-flex min-w-0 items-center gap-1">
              <Icon name="folder" size="sm" />
              <span className="truncate">{current?.name ?? "No project"}</span>
            </span>
          </FilterChip>
        }
      >
        <Suspense fallback={<Skeleton variant="row" />}>
          <ProjectList
            projects={projects}
            value={projectId}
            busy={adding}
            onPick={choose}
            onAdd={(found) => void add(found)}
            onNew={(name) => {
              setOpen(false);
              setMaking(name);
            }}
          />
        </Suspense>
      </AdaptivePopover>
      {making !== null && (
        <Suspense fallback={null}>
          <NewProjectDialog startName={making} startKind={session?.partition} onMade={choose} onClose={() => setMaking(null)} />
        </Suspense>
      )}
    </>
  );
}
