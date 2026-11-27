import { lazy, Suspense, useState } from "react";
import { AppFrameColumn, AppFrameInset, AppFramePageHead, EmptyState, FloatButton, Icon, ListRow, useAppFrame } from "@unicron/ui";
import { useConversation } from "../chat/conversation-state";
import { DOCS_PATH } from "../chat/route";
import { ProjectRows } from "../home/project-rows";
import { useProjects } from "../shell/projects";

const NewProjectDialog = lazy(() => import("../shell/new-project").then((m) => ({ default: m.NewProjectDialog })));

/**
 * Every project, most active first: the phone's Projects tab (Warpcore canvas, Phone). Each row says
 * what waits and runs in it and opens the project. The Library stands above them, since a phone has no
 * sidebar to reach them from, and New project sits in the head for the same reason.
 */
export function ProjectsPage() {
  const { sessions } = useConversation();
  const projects = useProjects(sessions);
  const { phone } = useAppFrame();
  const [making, setMaking] = useState(false);

  return (
    <AppFrameColumn aria-label="Projects">
      <div data-slot="projects" className="flex flex-col gap-6 pb-6">
        <AppFramePageHead
          size={phone ? "md" : "lg"}
          title="Projects"
          count={projects.length > 0 ? String(projects.length) : undefined}
          actions={<FloatButton size="m" icon="add" label="New project" onClick={() => setMaking(true)} />}
        />
        <AppFrameInset>
          <div className="flex flex-col gap-8">
            {/* The Library first (coverage canvas, decision 1): what every chat made, then each project. */}
            <div role="list" aria-label="Library">
              <ListRow role="listitem" metaStyle="plain" href={DOCS_PATH} leading={<Icon name="book" />} title="Library" meta="What your chats made, from every project" />
            </div>
            {projects.length > 0 ? (
              <ProjectRows projects={projects} />
            ) : (
              <EmptyState overline="Projects" title="No projects yet." body="Make one with New project, or move a chat into one." />
            )}
          </div>
        </AppFrameInset>
      </div>
      {making && (
        <Suspense fallback={null}>
          <NewProjectDialog onClose={() => setMaking(false)} />
        </Suspense>
      )}
    </AppFrameColumn>
  );
}
