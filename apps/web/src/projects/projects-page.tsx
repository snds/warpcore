import { lazy, Suspense, useState } from "react";
import type { Project } from "@warpcore/contracts";
import { AdaptiveMenu, AppFrameColumn, AppFrameInset, AppFramePageHead, EmptyState, FloatButton, Icon, IconTile, ListRow, useAppFrame } from "@unicron/ui";
import { useConversation } from "../chat/conversation-state";
import { DOCS_PATH } from "../chat/route";
import { ProjectRows } from "../home/project-rows";
import { projectsChanged, useInactiveProjects, useProjectsLoad } from "../shell/projects";
import { useSectionRefresh } from "../shell/refresh";
import { useProjectActions } from "./project-actions";
import { PageAction } from "../shell/page-action";
import { RowChevron, RowGroup } from "../shell/row-group";

const InactiveProjectsDialog = lazy(() => import("./project-mark").then((m) => ({ default: m.InactiveProjectsDialog })));
const ImportDialog = lazy(() => import("../imports/import-dialog").then((m) => ({ default: m.ImportDialog })));
const NewProjectDialog = lazy(() => import("../shell/new-project").then((m) => ({ default: m.NewProjectDialog })));

/**
 * Every project, most active first: the phone's Projects tab (Warpcore canvas, Phone). Each row says
 * what waits and runs in it and opens the project. The Library stands above them, since a phone has no
 * sidebar to reach them from, and New project sits in the head for the same reason. Import sits
 * beside the Library.
 */
export function ProjectsPage() {
  const { sessions, refreshSessions } = useConversation();
  const { projects, failed } = useProjectsLoad(sessions);
  const { phone } = useAppFrame();
  const [making, setMaking] = useState(false);
  // Pull to refresh (audit G13): the projects and the chats that say what's in them.
  const refresh = useSectionRefresh(() => {
    projectsChanged();
    return refreshSessions();
  });
  // The project menu, from a long press (audit G9), and the inactive projects, which a phone had no way to reach.
  const actions = useProjectActions(null);
  const [pressed, setPressed] = useState<Project | null>(null);
  const inactive = useInactiveProjects();
  const [showingInactive, setShowingInactive] = useState(false);
  // Import canvas, Entry: bringing work in from Claude starts beside New project, not only in a project's settings.
  const [importing, setImporting] = useState(false);

  return (
    <AppFrameColumn aria-label="Projects" list={!phone} onRefresh={refresh.onRefresh}>
      <div data-slot="projects" className="flex flex-col gap-6 pb-6">
        <AppFramePageHead
          bar
          size={phone ? "md" : "lg"}
          title="Projects"
          actions={
            phone ? (
              // Import beside New project on a phone's head (page review, Projects): two actions, no more.
              <>
                <PageAction phone icon="download" label="Import" onClick={() => setImporting(true)} />
                <PageAction phone icon="add" label="New project" primary onClick={() => setMaking(true)} />
              </>
            ) : (
              <PageAction phone={false} icon="add" label="New project" primary onClick={() => setMaking(true)} />
            )
          }
        />
        <AppFrameInset>
          <div className="flex flex-col gap-8">
            {/* The Library first (coverage canvas, decision 1): what every chat made, then each project. */}
            {/* One card on every size, each row's icon in the same neutral tile as a project's mark (visual QA, gap P2). */}
            <RowGroup label="Library">
              <ListRow role="listitem" metaStyle="plain" href={DOCS_PATH} leading={<IconTile icon="book" size="m" />} title="Library" meta="What your chats made, from every project" action={phone ? <RowChevron /> : undefined} />
              {!phone && (
                <ListRow
                  role="listitem"
                  metaStyle="plain"
                  render={<button type="button" className="text-left" onClick={() => setImporting(true)} />}
                  leading={<IconTile icon="download" size="m" />}
                  title="Import"
                  meta="From Claude, Claude Code, or Codex"
                />
              )}
            </RowGroup>
            {projects.length > 0 ? (
              <ProjectRows projects={projects} onLongPress={setPressed} />
            ) : failed ? (
              // A failed read is not "no projects" (screen brief SCR-projects, state error).
              <EmptyState size="sm" tone="critical" title="Projects couldn't be loaded" body="Check your connection and try again." actionLabel="Try again" onAction={projectsChanged} />
            ) : (
              <EmptyState size="sm" icon="folder" title="No projects yet" body="Make one with New project, or move a chat into one." />
            )}
            {inactive.length > 0 && (
              <RowGroup label="Inactive projects">
                <ListRow
                  role="listitem"
                  metaStyle="plain"
                  render={<button type="button" className="text-left" onClick={() => setShowingInactive(true)} />}
                  leading={<IconTile icon="archive" size="m" />}
                  title="Inactive projects"
                  meta={phone ? "Archived chats stay with them" : inactive.length === 1 ? "1 project" : `${inactive.length} projects`}
                  action={phone ? <RowChevron /> : undefined}
                />
              </RowGroup>
            )}
          </div>
        </AppFrameInset>
      </div>
      <AdaptiveMenu
        presentation="sheet"
        open={pressed !== null}
        onOpenChange={(next) => !next && setPressed(null)}
        overline="Project"
        title={pressed?.name ?? "Project"}
        trigger={<button type="button" hidden tabIndex={-1} aria-hidden="true" />}
      >
        {pressed && actions.items(pressed)}
      </AdaptiveMenu>
      {actions.layers}
      {showingInactive && (
        <Suspense fallback={null}>
          <InactiveProjectsDialog onClose={() => setShowingInactive(false)} onReactivated={() => void refreshSessions()} />
        </Suspense>
      )}
      {importing && (
        <Suspense fallback={null}>
          <ImportDialog onClose={() => setImporting(false)} />
        </Suspense>
      )}
      {making && (
        <Suspense fallback={null}>
          <NewProjectDialog onClose={() => setMaking(false)} />
        </Suspense>
      )}
    </AppFrameColumn>
  );
}
