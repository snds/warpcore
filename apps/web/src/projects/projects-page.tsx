import { AppFrameColumn, AppFrameInset, AppFramePageHead, EmptyState, Icon, ListRow, SectionHeader, useAppFrame } from "@unicron/ui";
import { useConversation } from "../chat/conversation-state";
import { DOCS_PATH } from "../chat/route";
import { ProjectRows } from "../home/project-rows";
import { useProjects } from "../shell/projects";

/**
 * Every project, most active first: the phone's Projects tab (Warpcore canvas, Phone). Each row says
 * what waits and runs in it and opens the project. Docs stand under it, since a phone has no
 * sidebar to reach them from.
 */
export function ProjectsPage() {
  const { sessions } = useConversation();
  const projects = useProjects(sessions);
  const { phone } = useAppFrame();

  return (
    <AppFrameColumn aria-label="Projects">
      <div data-slot="projects" className="flex flex-col gap-6 pb-6">
        <AppFramePageHead size={phone ? "md" : "lg"} title="Projects" count={projects.length > 0 ? String(projects.length) : undefined} />
        <AppFrameInset>
          <div className="flex flex-col gap-8">
            {projects.length > 0 ? <ProjectRows projects={projects} /> : <EmptyState overline="Projects" title="No projects yet." body="A project starts from a chat about one." />}
            <section aria-labelledby="projects-more" className="flex flex-col gap-1">
              <SectionHeader id="projects-more" title="Also here" level={2} />
              <div role="list" aria-label="Also here">
                <ListRow role="listitem" metaStyle="plain" href={DOCS_PATH} leading={<Icon name="document" />} title="Docs" meta="Canvases and notes from your chats" />
              </div>
            </section>
          </div>
        </AppFrameInset>
      </div>
    </AppFrameColumn>
  );
}
