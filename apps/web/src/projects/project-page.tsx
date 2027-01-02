import { lazy, Suspense, useEffect, useMemo } from "react";
import { api } from "../chat/api";
import {
  AppFrameColumn,
  AppFrameInset,
  AppFramePageHead,
  EmptyState,
  IconButton,
  Skeleton,
  Tabs,
  TabsList,
  TabsTrigger,
  useAppFrame,
} from "@unicron/ui";
import { useConversation } from "../chat/conversation-state";
import {
  notesPath,
  projectPath,
  projectSettingsPath,
  sessionPath,
  type ProjectView,
} from "../chat/route";
import { projectState, tasksByProject } from "../home/project-rows";
import { navigate, useRoute } from "../shell/navigation";
import { projectHref, projectsChanged, useProjectsLoad } from "../shell/projects";
import { useToast } from "../shell/toasts";
import { useAllTasks, useNeedsYou } from "../tasks/tasks-state";
import { ProjectThreads } from "./project-threads";
import { useProjectThreadCount } from "./thread-count";

const AboutProject = lazy(() =>
  import("./about-project").then((m) => ({ default: m.AboutProject })),
);

/**
 * One project on a phone (coverage canvas, Project on a phone; decision 2): its name, what waits and
 * runs in it, then one segmented control, Chat · Threads · Notes · About. Chat opens the project's own
 * chat; Threads is its threads by attention; Notes opens its notes, three taps from anywhere (navigation
 * canvas, A project's notes on the phone; Sean, 2027-01-02); About is what it knows and holds. The app's
 * tabs stay below.
 * Wider, a project with a chat opens on that chat with the panel beside it; one without stays here.
 * Chat is always there: a project with no chat yet gets one when it is picked.
 */
export function ProjectPage({
  id,
  view = "threads",
}: {
  id: string;
  view?: ProjectView;
}) {
  const route = useRoute();
  const { phone } = useAppFrame();
  const { sessions, refreshSessions } = useConversation();
  const toast = useToast();
  const { projects, failed } = useProjectsLoad(sessions);
  const project = projects.find((p) => p.id === id);
  const { tasks: waiting } = useNeedsYou();
  const { tasks: all } = useAllTasks();
  const counts = useMemo(
    () => tasksByProject(waiting, all).get(id) ?? { waiting: 0, running: 0 },
    [all, id, waiting],
  );
  const threads = useProjectThreadCount(id);
  const projectChat = sessions.find(
    (s) => s.kind === "project_chat" && s.projectId === id,
  );

  // Wider, a project with a chat opens there, its panel beside it. One with no chat yet stays here.
  useEffect(() => {
    if (!phone && project && projectChat)
      navigate(projectHref(project, sessions), { replace: true });
  }, [phone, project, projectChat, sessions]);

  const pick = (next: unknown) => {
    if (next === "chat" && projectChat) navigate(sessionPath(projectChat.id));
    // A project with no chat yet gets one now, and opens on it.
    else if (next === "chat")
      void api.projectChat(id).then(
        ({ chatId }) => {
          void refreshSessions();
          navigate(sessionPath(chatId));
        },
        () => toast("The project's chat couldn't open. Try again."),
      );
    // Its notes are a page of their own, and Back is here.
    else if (next === "notes") navigate(notesPath(id));
    // Switching views replaces the address: Back still leaves the project, not the last view.
    else if (next === "threads" || next === "context")
      navigate(projectPath(id, next), { replace: true });
  };

  const name = project?.name ?? "Project";
  return (
    // The same list column as Projects and the Library: centred, with the page's head in the top bar (visual QA, gap P1).
    <AppFrameColumn aria-label={name} list={!phone}>
      <div data-slot="project-page" className="flex flex-col gap-4 pb-6">
        {/* A phone names the project in its top row (./shell/phone-chrome.tsx); wider, the page has its head. */}
        {!phone && (
          <AppFramePageHead
            bar
            size="lg"
            // Only news: what waits or runs. "Quiet" said nothing (visual QA, gap P1).
            overline={counts.waiting + counts.running > 0 ? projectState(counts.waiting, counts.running) : undefined}
            title={name}
            actions={
              <IconButton
                icon="settings"
                label={`Settings for ${name}`}
                onClick={() => navigate(projectSettingsPath(id))}
              />
            }
          />
        )}
        {/* The phone's 16 from the screen's edges, as the Projects list keeps them. */}
        <AppFrameInset>
          {failed && !project ? (
            // A failed read is not an empty project (screen brief SCR-project, state error).
            <EmptyState size="sm" tone="critical" title="This project couldn't be loaded" body="Check your connection and try again." actionLabel="Try again" onAction={projectsChanged} />
          ) : (
          <div className="flex flex-col gap-4">
            <Tabs value={view} onValueChange={pick}>
              <TabsList aria-label="Project" size="fill">
                <TabsTrigger value="chat">Chat</TabsTrigger>
                <TabsTrigger value="threads" mark={threads ?? undefined}>
                  Threads
                </TabsTrigger>
                {phone && <TabsTrigger value="notes">Notes</TabsTrigger>}
                <TabsTrigger value="context">About</TabsTrigger>
              </TabsList>
            </Tabs>
            {view === "context" ? (
              <Suspense fallback={<Skeleton variant="row" />}>
                <AboutProject projectId={id} />
              </Suspense>
            ) : (
              <ProjectThreads projectId={id} route={route} headless />
            )}
          </div>
          )}
        </AppFrameInset>
      </div>
    </AppFrameColumn>
  );
}
