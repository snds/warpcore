import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Button, buttonVariants, Icon, ListRow, useAppFrame } from "@unicron/ui";
import { RowChevron, RowGroup } from "../shell/row-group";
import { ProjectsResponse, type Project } from "@warpcore/contracts";
import { apiRequest } from "../chat/api";
import { PROJECTS_CHANGED } from "../shell/projects";
import { projectSettingsPath } from "../chat/route";

const NewProjectDialog = lazy(() => import("../shell/new-project").then((m) => ({ default: m.NewProjectDialog })));

/** On the device once the person hid the setup list, or finished it. */
export const SETUP_KEY = "warpcore.setupList";

function readHidden(): boolean {
  try {
    return localStorage.getItem(SETUP_KEY) !== null;
  } catch {
    return false;
  }
}

function saveHidden() {
  try {
    localStorage.setItem(SETUP_KEY, "hidden");
  } catch {
    // A private window can refuse storage: the list shows again next time.
  }
}

/** Opened from the Home Screen: no browser bar around it. */
function installed(): boolean {
  if (typeof window === "undefined") return false;
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone;
  return standalone === true || window.matchMedia?.("(display-mode: standalone)").matches === true;
}

type Step = { id: string; title: string; how: string; done: boolean; action: ReactNode; href?: string | null; onOpen?: () => void };

/** The steps, each ticked from what the app already knows. Pure, so it can be tested without a screen. */
export function setupSteps(projects: readonly Project[], { phone, standalone }: { phone: boolean; standalone: boolean }) {
  const first = projects[0];
  return {
    project: projects.length > 0,
    repo: projects.some((p) => (p.repos?.length ?? 0) > 0),
    linear: projects.some((p) => p.linear === true),
    install: phone ? standalone : null,
    first,
  };
}

const link = (href: string, label: string, words: string) => (
  <a href={href} aria-label={label} className={buttonVariants({ variant: "secondary", size: "sm" })}>
    {words}
  </a>
);

/**
 * G10: a short setup list on Home after the first run, for someone who has just connected a model.
 * Each step ticks itself from what the app knows, and opens where it's done. The list goes once
 * every step is done, or for good when the person hides it. Notifications join once they exist (G3).
 */
// The last projects read, so the list draws at once when Home comes back instead of popping in (visual QA, 2026-11-29).
let lastProjects: Project[] | null = null;
/** Drops the kept projects (tests start from nothing read). */
export function forgetSetupProjects() {
  lastProjects = null;
}

export function SetupList() {
  const { phone } = useAppFrame();
  const [hidden, setHidden] = useState(readHidden);
  const [making, setMaking] = useState(false);
  // Its own read, so nothing shows until the answer is in: no "Make a project" flashing past someone who has ten.
  const [projects, setProjectsState] = useState<Project[] | null>(lastProjects);
  const setProjects = (next: Project[]) => {
    lastProjects = next;
    setProjectsState(next);
  };
  useEffect(() => {
    if (hidden) return;
    let live = true;
    const read = () =>
      apiRequest(ProjectsResponse, "/projects").then(
        (r) => live && setProjects(r.projects.filter((p) => !p.unsorted)),
        () => {},
      );
    void read();
    window.addEventListener(PROJECTS_CHANGED, read);
    return () => {
      live = false;
      window.removeEventListener(PROJECTS_CHANGED, read);
    };
  }, [hidden]);

  if (hidden || projects === null) return null;
  const facts = setupSteps(projects, { phone, standalone: installed() });
  const settingsOf = (section: "repos" | "connectors") => (facts.first ? projectSettingsPath(facts.first.id, section) : null);
  const steps: Step[] = [
    {
      id: "project",
      title: "Make a project",
      how: "Chats, tasks and docs about one thing stay together.",
      done: facts.project,
      onOpen: () => setMaking(true),
      action: (
        <Button variant="secondary" size="sm" onClick={() => setMaking(true)}>
          New project
        </Button>
      ),
    },
    {
      id: "repo",
      title: "Add a repo",
      how: "Tasks work in it and push their changes.",
      done: facts.repo,
      href: settingsOf("repos"),
      action: settingsOf("repos") ? link(settingsOf("repos")!, "Add a repo", "Add") : null,
    },
    {
      id: "linear",
      title: "Connect Linear",
      how: "Issues show as tasks, and tasks update their issues.",
      done: facts.linear,
      href: settingsOf("connectors"),
      action: settingsOf("connectors") ? link(settingsOf("connectors")!, "Connect Linear", "Connect") : null,
    },
    ...(facts.install === null
      ? []
      : [{ id: "install", title: "Add to Home Screen", how: "In Safari: Share, then Add to Home Screen.", done: facts.install, action: null }]),
  ];

  const left = steps.filter((s) => !s.done).length;
  if (left === 0) return null;

  const hide = () => {
    saveHidden();
    setHidden(true);
  };

  // Only what's left (page review, Home): a done step leaves the list. On a phone a row opens where it's done.
  const open = steps.filter((s) => !s.done);
  return (
    <>
      <RowGroup
        label="Set up Warpcore"
        title="Set up Warpcore"
        data-setup-list=""
        action={
          <Button variant="ghost" size="sm" onClick={hide}>
            Hide
          </Button>
        }
      >
        {open.map((step) => (
          <ListRow
            key={step.id}
            role="listitem"
            data-step={step.id}
            metaStyle="plain"
            title={step.title}
            meta={step.how}
            // A step still to do: its open circle at 24, to balance the title and its line (Sean, 2026-11-30).
            leading={<Icon name="radio-button" tone="muted" size={24} />}
            href={phone && step.href ? step.href : undefined}
            onClick={phone && !step.href ? step.onOpen : undefined}
            action={phone ? (step.href || step.onOpen ? <RowChevron /> : undefined) : (step.action ?? undefined)}
          />
        ))}
      </RowGroup>
      {making && (
        <Suspense fallback={null}>
          <NewProjectDialog onClose={() => setMaking(false)} />
        </Suspense>
      )}
    </>
  );
}
