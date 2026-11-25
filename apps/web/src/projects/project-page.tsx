import { useEffect, useMemo } from "react";
import { AppFrameColumn, AppFrameInset, AppFramePageHead, useAppFrame } from "@unicron/ui";
import { useConversation } from "../chat/conversation-state";
import { projectState, tasksByProject } from "../home/project-rows";
import { navigate, useRoute } from "../shell/navigation";
import { projectHref, useProjects } from "../shell/projects";
import { useAllTasks, useNeedsYou } from "../tasks/tasks-state";
import { ProjectThreads } from "./project-threads";

/**
 * One project on a phone (Warpcore canvas, Phone: project tabs): its name, what waits and runs in
 * it, and its threads by attention. The phone's chrome gives it the project's own tabs. Wider, the
 * project page is its chat with the threads column beside it, so this address goes there.
 */
export function ProjectPage({ id }: { id: string }) {
  const route = useRoute();
  const { phone } = useAppFrame();
  const { sessions } = useConversation();
  const projects = useProjects(sessions);
  const project = projects.find((p) => p.id === id);
  const { tasks: waiting } = useNeedsYou();
  const { tasks: all } = useAllTasks();
  const counts = useMemo(() => tasksByProject(waiting, all).get(id) ?? { waiting: 0, running: 0 }, [all, id, waiting]);

  useEffect(() => {
    if (!phone && project) navigate(projectHref(project, sessions), { replace: true });
  }, [phone, project, sessions]);

  const name = project?.name ?? "Project";
  return (
    <AppFrameColumn aria-label={name}>
      <div data-slot="project-page" className="flex flex-col pb-6">
        <AppFramePageHead size="md" overline={projectState(counts.waiting, counts.running)} title={name} />
        {/* The phone's 16 from the screen's edges, as the Projects list keeps them. */}
        <AppFrameInset>
          <ProjectThreads projectId={id} route={route} headless />
        </AppFrameInset>
      </div>
    </AppFrameColumn>
  );
}
