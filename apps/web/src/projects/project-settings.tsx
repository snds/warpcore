import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  AppFrameInset,
  AppFramePageHead,
  Banner,
  Button,
  EmptyState,
  FieldRow,
  FieldRowAction,
  FieldRowValue,
  IconTile,
  SectionHeader,
  SettingsFrame,
  Skeleton,
  TextField,
  useAppFrame,
  type SettingsSection as FrameSection,
} from "@unicron/ui";
import type { Automation, Project } from "@warpcore/contracts";
import { AutomationRow } from "../automations/automations-page";
import { NewAutomation } from "../automations/new-automation";
import {
  ProjectConnectors,
  ProjectContextSection,
  ProjectNotifications,
  ProjectRepos,
} from "./project-settings-sections";
import { api } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import {
  AUTOMATIONS_PATH,
  PROJECT_SETTINGS_LABEL,
  PROJECT_SETTINGS_SECTIONS,
  projectPath,
  projectSettingsPath,
  type ProjectSettingsSection,
} from "../chat/route";
import { DetailChrome } from "../shell/detail-chrome";
import { goBack, navigate } from "../shell/navigation";
import {
  projectHref,
  projectMark,
  projectsChanged,
  useProjects,
} from "../shell/projects";
import { useToast, useUndoToast } from "../shell/toasts";
import { wordsFor } from "../tasks/task-block";

const ImportsList = lazy(() => import("../imports/imports-list").then((m) => ({ default: m.ImportsList })));
const ImportDialog = lazy(() => import("../imports/import-dialog").then((m) => ({ default: m.ImportDialog })));
const ProjectMarkDialog = lazy(() =>
  import("./project-mark").then((m) => ({ default: m.ProjectMarkDialog })),
);
const RenameProjectDialog = lazy(() =>
  import("./project-mark").then((m) => ({ default: m.RenameProjectDialog })),
);
const DeleteProjectQuestion = lazy(() =>
  import("./project-mark").then((m) => ({ default: m.DeleteProjectQuestion })),
);

/** Each section's icon and its one line under the title (coverage canvas, Project Settings). */
const ABOUT: Record<
  ProjectSettingsSection,
  { icon: FrameSection["icon"]; description: string }
> = {
  general: {
    icon: "settings",
    description: "Its name, its look and its kind.",
  },
  instructions: {
    icon: "text--long-paragraph",
    description: "Every chat in this project reads these first.",
  },
  repos: {
    icon: "git--repo",
    description: "Where its tasks work, and its folder.",
  },
  context: {
    icon: "folder--open",
    description: "Where its memory, handoff and artifacts live.",
  },
  connectors: {
    icon: "plug",
    description: "Linear and the sources its tasks may download from.",
  },
  notifications: {
    icon: "notification",
    description: "What it tells you about.",
  },
  import: {
    icon: "workspace--import",
    description: "Bring in a Claude project, or refresh it.",
  },
  automations: {
    icon: "timer",
    description: "What runs on a schedule in this project.",
  },
  danger: {
    icon: "warning--alt",
    description: "Make it inactive, or delete it for good.",
  },
};

const KIND = { personal: "Personal", work: "Work" } as const;

/**
 * The person's instructions for the project: plain words every chat in it reads first, right after
 * Chat's own rules. Save turns on once they change; a failure says why and keeps what was typed.
 */
function ProjectInstructions({ project }: { project: Project }) {
  const saved = project.instructions ?? "";
  const [words, setWords] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const toast = useToast();
  // Another device's save (or this one's) arrives with the project; it replaces the box only when nothing is being typed.
  const last = useRef(saved);
  useEffect(() => {
    const before = last.current;
    last.current = saved;
    setWords((now) => (now === before ? saved : now));
  }, [saved]);
  const changed = words.trim() !== saved.trim();
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await api.updateProject(project.id, { instructions: words });
      projectsChanged();
      toast("Instructions saved");
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <TextField
        multiline
        maxRows={16}
        label="Instructions"
        helper="Plain words, like “Answer in one line” or “Use Unicron parts only”."
        error={problem ?? undefined}
        maxLength={10_000}
        value={words}
        disabled={busy}
        onChange={(e) => setWords(e.target.value)}
      />
      <div className="flex gap-2">
        <Button
          loading={busy}
          disabled={!changed}
          focusableWhenDisabled
          disabledReason={
            changed ? undefined : "Change the instructions first."
          }
          onClick={() => void save()}
        >
          Save
        </Button>
        {changed && (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => setWords(saved)}
          >
            Discard
          </Button>
        )}
      </div>
    </div>
  );
}

/** This project's automations, each with Run now and its switch, as on the Automations page. */
function ProjectAutomations({
  projectId,
  projectName,
}: {
  projectId: string;
  projectName: string;
}) {
  const [list, setList] = useState<Automation[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [editing, setEditing] = useState<Automation | null>(null);
  useEffect(() => {
    let live = true;
    api.automations().then(
      (all) => live && setList(all.filter((a) => a.projectId === projectId)),
      (err) => live && setProblem(wordsFor(err)),
    );
    return () => {
      live = false;
    };
  }, [projectId]);
  const replace = (next: Automation) =>
    setList(
      (rows) => rows?.map((a) => (a.id === next.id ? next : a)) ?? [next],
    );
  return (
    <div className="flex flex-col gap-3">
      {problem && <Banner tone="critical" size="compact" body={problem} />}
      {list === null && !problem ? (
        <Skeleton variant="row" />
      ) : list?.length ? (
        <ul role="list" aria-label="This project's automations">
          {list.map((a) => (
            <AutomationRow
              key={a.id}
              automation={a}
              onChange={replace}
              onProblem={setProblem}
              onOpen={() => setEditing(a)}
            />
          ))}
        </ul>
      ) : (
        list && (
          <EmptyState
            title="No automations here yet."
            body="One made here runs in this project."
          />
        )
      )}
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" onClick={() => setMaking(true)}>
          New automation
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate(AUTOMATIONS_PATH)}
        >
          Open Automations
        </Button>
      </div>
      <NewAutomation
        open={making}
        onOpenChange={setMaking}
        projectId={projectId}
        projectName={projectName}
        onMade={(made) => setList((rows) => [made, ...(rows ?? [])])}
      />
      <NewAutomation
        open={editing !== null}
        editing={editing}
        onOpenChange={(open) => !open && setEditing(null)}
        onMade={replace}
        onDeleted={(id) => setList((rows) => rows?.filter((a) => a.id !== id) ?? rows)}
      />
    </div>
  );
}

/**
 * Project Settings (coverage canvas, decision 5): a page with its own sections, as app Settings is, in
 * Unicron's `SettingsFrame`. General holds its name, its icon and colour, and its kind; Instructions are
 * the person's words every chat in it reads first; Automations lists
 * what runs in it; Danger zone makes it inactive (with Undo) or deletes it after its name is typed.
 * Each section has its own address, so Back and a link land on it. A phone shows the list, then pushes one.
 */
export function ProjectSettingsPage({
  id,
  section,
}: {
  id: string;
  section: ProjectSettingsSection | null;
}) {
  const { phone, split } = useAppFrame();
  const { sessions, refreshSessions } = useConversation();
  const projects = useProjects(sessions);
  const project = projects.find((p) => p.id === id);
  const [acting, setActing] = useState<"rename" | "mark" | "delete" | "import" | null>(
    null,
  );
  const toast = useToast();
  const offerUndo = useUndoToast();
  const open = section ?? (split ? "general" : null);
  const home = projectSettingsPath(id);

  if (!project) {
    return (
      <AppFrameInset>
        <div className="flex flex-col gap-3 pt-6">
          <Skeleton variant="row" />
          <Skeleton variant="row" />
        </div>
      </AppFrameInset>
    );
  }

  const mark = projectMark(project);
  const sections: FrameSection[] = PROJECT_SETTINGS_SECTIONS.map((value) => ({
    value,
    label: PROJECT_SETTINGS_LABEL[value],
    ...ABOUT[value],
  }));

  // As from the sidebar: at once, with Undo. Its chats are archived with it, and the page goes Home.
  const deactivate = async () => {
    try {
      await api.updateProject(project.id, { archived: true });
    } catch {
      toast(`${project.name} couldn't be made inactive. Try again.`);
      return;
    }
    projectsChanged();
    void refreshSessions();
    navigate("/");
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

  return (
    <>
      {/* A phone has one top row (coverage canvas): the project's name over its list, Back to the project; a section's name over a section. */}
      {phone &&
        (section ? (
          <DetailChrome
            back={{ onBack: () => goBack(home), label: "Back to Settings" }}
          />
        ) : (
          <DetailChrome
            title={project.name}
            back={{
              onBack: () => goBack(projectPath(project.id)),
              label: `Back to ${project.name}`,
            }}
          />
        ))}
      <SettingsFrame
        label="Project settings"
        sections={sections}
        value={open}
        onValueChange={(next) =>
          next
            ? navigate(projectSettingsPath(id, next as ProjectSettingsSection))
            : goBack(home)
        }
        head={
          phone ? undefined : (
            <AppFramePageHead
              overline="Settings"
              title={project.name}
              actions={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate(projectHref(project, sessions))}
                >
                  Open project
                </Button>
              }
            />
          )
        }
      >
        <AppFrameInset>
          {open === "general" && (
            <>
              <SectionHeader title="Name and look" />
              <FieldRow
                size={phone ? "stacked" : "default"}
                label="Icon and colour"
                action={
                  <FieldRowAction onClick={() => setActing("mark")}>
                    Change
                  </FieldRowAction>
                }
              >
                <IconTile icon={mark.icon} swatch={mark.swatch} size="s" />
              </FieldRow>
              <FieldRow
                size={phone ? "stacked" : "default"}
                label="Name"
                action={
                  <FieldRowAction onClick={() => setActing("rename")}>
                    Rename
                  </FieldRowAction>
                }
              >
                {/* A name is words, not a code: body type, wrapping between words on a narrow screen. */}
                <FieldRowValue truncate="wrap">
                  <span className="type-body">{project.name}</span>
                </FieldRowValue>
              </FieldRow>
              <FieldRow
                size={phone ? "stacked" : "default"}
                label="Kind"
                description="Work projects only use models and connectors allowed for work. A project keeps its kind."
              >
                <FieldRowValue truncate="wrap">
                  <span className="type-body">{KIND[project.partition]}</span>
                </FieldRowValue>
              </FieldRow>
            </>
          )}
          {open === "instructions" && <ProjectInstructions project={project} />}
          {open === "repos" && <ProjectRepos project={project} />}
          {open === "context" && <ProjectContextSection project={project} />}
          {open === "connectors" && (
            <ProjectConnectors
              project={project}
              everyName={projects.map((p) => p.name)}
            />
          )}
          {open === "notifications" && (
            <ProjectNotifications project={project} />
          )}
          {open === "import" && (
            <>
              <SectionHeader title="Imports" />
              <Suspense fallback={<Skeleton variant="row" />}>
                <ImportsList refresh={acting === null ? 1 : 0} />
              </Suspense>
              <FieldRow
                label="Import from Claude"
                description="Brings in a Claude project's chats, artifacts and instructions, or what's new since the last time. Claude's copy isn't changed."
                action={<FieldRowAction onClick={() => setActing("import")}>Import</FieldRowAction>}
              >
                {" "}
              </FieldRow>
            </>
          )}
          {open === "automations" && (
            <ProjectAutomations
              projectId={project.id}
              projectName={project.name}
            />
          )}
          {open === "danger" && (
            <>
              <FieldRow
                label="Make inactive"
                description="Archives its chats and hides it. Its artifacts stay in the Library."
                action={
                  <FieldRowAction onClick={() => void deactivate()}>
                    Make inactive
                  </FieldRowAction>
                }
              >
                {" "}
              </FieldRow>
              <FieldRow
                label="Delete project"
                description="Removes its chats, tasks, docs, artifacts and automations for good."
                action={
                  <FieldRowAction onClick={() => setActing("delete")}>
                    Delete
                  </FieldRowAction>
                }
              >
                {" "}
              </FieldRow>
            </>
          )}
        </AppFrameInset>
      </SettingsFrame>
      {acting && (
        <Suspense fallback={null}>
          {acting === "import" ? (
            <ImportDialog onClose={() => setActing(null)} />
          ) : acting === "rename" ? (
            <RenameProjectDialog
              project={project}
              onClose={() => setActing(null)}
            />
          ) : acting === "mark" ? (
            <ProjectMarkDialog
              project={project}
              onClose={() => setActing(null)}
            />
          ) : (
            <DeleteProjectQuestion
              project={project}
              onClose={() => setActing(null)}
              onDeleted={() => {
                void refreshSessions();
                setActing(null);
                navigate("/");
              }}
            />
          )}
        </Suspense>
      )}
    </>
  );
}
