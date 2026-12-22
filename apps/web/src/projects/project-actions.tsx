import { lazy, Suspense, useState, type ReactNode } from "react";
import { AdaptiveMenuItem, AdaptiveMenuRadioGroup, AdaptiveMenuRadioItem, AdaptiveMenuSeparator } from "@unicron/ui";
import type { Project, ProjectStatus } from "@warpcore/contracts";
import { api } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { projectSettingsPath } from "../chat/route";
import { navigate } from "../shell/navigation";
import { projectsChanged } from "../shell/projects";
import { PROJECT_STATUS } from "./status";
import { useToast, useUndoToast } from "../shell/toasts";

// Loaded on first use: its dialog parts stay out of the first load.
const ProjectMarkDialog = lazy(() => import("./project-mark").then((m) => ({ default: m.ProjectMarkDialog })));
const RenameProjectDialog = lazy(() => import("./project-mark").then((m) => ({ default: m.RenameProjectDialog })));
const DeleteProjectQuestion = lazy(() => import("./project-mark").then((m) => ({ default: m.DeleteProjectQuestion })));

type ProjectAction = "rename" | "mark" | "delete";

/**
 * A project's menu (TH.3), one set of rows for the sidebar's overflow menu and the phone's long-press sheet
 * (audit G9): Pin, Mark as unread, Rename, Icon and colour, Settings, Status, Make inactive (with Undo), Delete.
 * `items` draws the rows for one project; `layers` holds the dialogs they open. `openProject` is the project
 * on screen, which goes Home when it's made inactive or deleted.
 */
export function useProjectActions(openProject: string | null | undefined): { items: (project: Project) => ReactNode; layers: ReactNode } {
  const { refreshSessions } = useConversation();
  const [acting, setActing] = useState<{ project: Project; action: ProjectAction } | null>(null);
  const toast = useToast();
  const offerUndo = useUndoToast();

  // Pin, Mark as unread and Status change only the row, so a failure says so and nothing else moves.
  const mark = (project: Project, change: { pinned?: boolean; unread?: boolean; status?: ProjectStatus }) =>
    void api.updateProject(project.id, change).then(projectsChanged, () => toast(`${project.name} couldn't be changed. Try again.`));

  // Make inactive at once, with Undo: its chats are archived with it, still tagged to it, and it leaves the lists.
  const deactivate = async (project: Project) => {
    try {
      await api.updateProject(project.id, { archived: true });
    } catch {
      toast(`${project.name} couldn't be made inactive. Try again.`);
      return;
    }
    projectsChanged();
    void refreshSessions();
    if (openProject === project.id) navigate("/");
    offerUndo({
      what: `${project.name} is inactive`,
      undo: () =>
        void api.updateProject(project.id, { archived: false }).then(
          () => {
            projectsChanged();
            void refreshSessions();
          },
          () => toast(`${project.name} couldn't be made active. Try again.`),
        ),
    });
  };

  const items = (p: Project) => (
    <>
      <AdaptiveMenuItem icon={p.pinned ? "pin--filled" : "pin"} shortcut="P" onSelect={() => mark(p, { pinned: !p.pinned })}>
        {p.pinned ? "Unpin" : "Pin"}
      </AdaptiveMenuItem>
      {!p.unread && openProject !== p.id && (
        <AdaptiveMenuItem icon="email--new" shortcut="U" onSelect={() => mark(p, { unread: true })}>
          Mark as unread
        </AdaptiveMenuItem>
      )}
      <AdaptiveMenuItem icon="edit" shortcut="R" onSelect={() => setActing({ project: p, action: "rename" })}>
        Rename
      </AdaptiveMenuItem>
      <AdaptiveMenuItem icon="color-palette" shortcut="I" onSelect={() => setActing({ project: p, action: "mark" })}>
        Icon and colour
      </AdaptiveMenuItem>
      <AdaptiveMenuItem icon="settings" shortcut="S" onSelect={() => navigate(projectSettingsPath(p.id))}>
        Settings
      </AdaptiveMenuItem>
      <AdaptiveMenuSeparator />
      <AdaptiveMenuRadioGroup label="Status" value={p.status ?? "active"} onValueChange={(status) => mark(p, { status: status as ProjectStatus })}>
        {Object.entries(PROJECT_STATUS).map(([value, label]) => (
          <AdaptiveMenuRadioItem key={value} value={value}>
            {label}
          </AdaptiveMenuRadioItem>
        ))}
      </AdaptiveMenuRadioGroup>
      <AdaptiveMenuSeparator />
      <AdaptiveMenuItem icon="archive" shortcut="A" onSelect={() => void deactivate(p)}>
        Make inactive
      </AdaptiveMenuItem>
      <AdaptiveMenuItem icon="trash-can" shortcut="D" onSelect={() => setActing({ project: p, action: "delete" })}>
        Delete
      </AdaptiveMenuItem>
    </>
  );

  const layers = acting && (
    <Suspense fallback={null}>
      {acting.action === "rename" ? (
        <RenameProjectDialog project={acting.project} onClose={() => setActing(null)} />
      ) : acting.action === "mark" ? (
        <ProjectMarkDialog project={acting.project} onClose={() => setActing(null)} />
      ) : (
        <DeleteProjectQuestion
          project={acting.project}
          onClose={() => setActing(null)}
          onDeleted={() => {
            // Everything specific to it is gone: the lists read again, and an open page goes Home.
            void refreshSessions();
            if (openProject === acting.project.id) navigate("/");
            setActing(null);
          }}
        />
      )}
    </Suspense>
  );

  return { items, layers };
}
