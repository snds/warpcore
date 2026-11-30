import { lazy, Suspense, useState, type ReactNode } from "react";
import { Button, buttonVariants, Icon, ListRow, useAppFrame } from "@unicron/ui";
import { RowChevron, RowGroup } from "../shell/row-group";
import { ConnectorsResponse, ProjectsResponse, type Project } from "@warpcore/contracts";
import { apiRequest } from "../chat/api";
import { PROJECTS_CHANGED } from "../shell/projects";
import { CONNECTORS_CHANGED, sharedRead, useFtuSetup, type FtuStep } from "../shell/ftu-setup";
import { projectSettingsPath, settingsPath } from "../chat/route";

const NewProjectDialog = lazy(() => import("../shell/new-project").then((m) => ({ default: m.NewProjectDialog })));

/** On the device once the person hid the setup list, or finished it. */
export const SETUP_KEY = "warpcore.setupList";

/** Opened from the Home Screen: no browser bar around it. */
function installed(): boolean {
  if (typeof window === "undefined") return false;
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone;
  return standalone === true || window.matchMedia?.("(display-mode: standalone)").matches === true;
}

type Step = { id: string; title: string; how: string; done: boolean; action: ReactNode; href?: string | null; onOpen?: () => void };

/** The steps, each ticked from what the app already knows. Pure, so it can be tested without a screen. */
export function setupSteps(projects: readonly Project[], { phone, standalone, linearSignedIn = false }: { phone: boolean; standalone: boolean; linearSignedIn?: boolean }) {
  const first = projects[0];
  return {
    project: projects.length > 0,
    repo: projects.some((p) => (p.repos?.length ?? 0) > 0),
    // Done once Linear is signed in (Settings › Connectors, Warpcore's own or Synapse's), or a project already uses it.
    linear: linearSignedIn || projects.some((p) => p.linear === true),
    linearSignedIn,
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
// The last answers read, so the list draws at once when Home comes back instead of popping in (visual QA, 2026-11-29).
let lastProjects: Project[] | null = null;
let lastDone: Record<string, boolean> = {};
/** Drops the kept answers (tests start from nothing read). */
export function forgetSetupProjects() {
  lastProjects = null;
  lastDone = {};
  readProjects.forget();
  readLinear.forget();
}

const readProjects = sharedRead(() =>
  apiRequest(ProjectsResponse, "/projects").then((r) => {
    lastProjects = r.projects.filter((p) => !p.unsorted);
    return lastProjects;
  }),
);
// A sign-in that's about to run out still counts: Settings warns about that, not this list.
const readLinear = sharedRead(() =>
  apiRequest(ConnectorsResponse, "/connectors").then((r) => r.connectors.some((c) => c.id === "linear" && (c.state === "connected" || c.state === "expiring"))),
);

/**
 * What ticks each step (FTU setup, Sean 2026-11-30): real app state, read again when it can change.
 * Kept apart from Tasks on purpose: a step is a fact about the app, not work someone tracks.
 */
export function setupSignals(phone: boolean): FtuStep[] {
  return [
    { id: "project", check: async () => (await readProjects()).length > 0, listens: [PROJECTS_CHANGED] },
    { id: "repo", check: async () => (await readProjects()).some((p) => (p.repos?.length ?? 0) > 0), listens: [PROJECTS_CHANGED] },
    {
      id: "linear",
      // Signed in (Warpcore's own sign-in or Synapse's), or a project already uses it.
      check: async () => (await readLinear()) || (await readProjects()).some((p) => p.linear === true),
      listens: [CONNECTORS_CHANGED, PROJECTS_CHANGED],
    },
    ...(phone ? [{ id: "install", check: installed }] : []),
  ];
}

export function SetupList() {
  const { phone } = useAppFrame();
  const [making, setMaking] = useState(false);
  const { done, ready, hidden, hide } = useFtuSetup(SETUP_KEY, setupSignals(phone), lastDone);
  lastDone = done;

  // Nothing shows until every step has been read: no "Make a project" flashing past someone who has ten.
  if (hidden || !ready) return null;
  const projects = lastProjects ?? [];
  const facts = { ...setupSteps(projects, { phone, standalone: installed(), linearSignedIn: done.linear === true }), ...done };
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
      // The sign-in lives in Settings › Connectors; a project only picks it up after that.
      href: settingsPath("connectors"),
      action: link(settingsPath("connectors"), "Connect Linear", "Connect"),
    },
    ...(facts.install === null
      ? []
      : [{ id: "install", title: "Add to Home Screen", how: "In Safari: Share, then Add to Home Screen.", done: facts.install, action: null }]),
  ];

  if (steps.every((s) => s.done)) return null;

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
