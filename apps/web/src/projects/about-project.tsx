import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, IconButton } from "@unicron/ui";
import type { BrainNotesResponse, BrainProposal, TaskView } from "@warpcore/contracts";
import { nextWords } from "../automations/words";
import { useAutomations } from "../automations/use-automations";
import { FactoriesResponse, type Factory } from "@warpcore/contracts/project-asks";
import { apiRequest, Offline } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { AUTOMATIONS_PATH, notesPath, projectSettingsPath } from "../chat/route";
import { notesApi } from "../notes/notes-api";
import { offlineNotes } from "../notes/offline-notes";
import { navigate } from "../shell/navigation";
import { useProjects } from "../shell/projects";
import { repoPath } from "../tasks/task-words";
import { useAllTasks } from "../tasks/tasks-state";
import { Fact, Line, Part } from "./about-parts";
import { ContextAsk } from "./context-ask";
import { ProjectAccounts } from "./project-accounts";
import { ProjectLimits } from "./project-limits";

/** `warpcore 36`, from a pull request's address, or null when it isn't one. */
export function prName(url: string): string | null {
  const match = /^https:\/\/[^/]+\/[^/]+\/([^/]+)\/pull\/(\d+)/.exec(url);
  return match ? `${match[1]} ${match[2]}` : null;
}

/** A project's repos, and its pull requests, newest first. */
export function projectFacts(tasks: readonly TaskView[], own: readonly string[] = []) {
  const repos = [...new Set([...own, ...tasks.map((t) => t.repo?.remote).filter((r): r is string => !!r)].map(repoPath))];
  const prs = tasks
    .filter((t) => t.resultUrl && prName(t.resultUrl))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((t) => ({ task: t, name: prName(t.resultUrl!)!, url: t.resultUrl! }));
  return { repos, prs };
}

/** The project's notes and the changes proposed to them, read when the overview shows. With no connection, the ones kept here. Any other failed read shows none. */
function useKnowledge(projectId: string) {
  const [read, setRead] = useState<BrainNotesResponse | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    notesApi.notes(projectId).then(
      (r) => live && setRead(r),
      async (err) => {
        const kept = err instanceof Offline ? await offlineNotes.notes(projectId) : undefined;
        if (live) setRead(kept?.read ?? null);
      },
    );
    return () => {
      live = false;
    };
  }, [projectId, attempt]);
  return { read, reload: useCallback(() => setAttempt((n) => n + 1), []) };
}

/** The steps it repeats, each to where they're changed. A failed read shows none. */
function FactoryLines({ projectId }: { projectId: string }) {
  const [list, setList] = useState<Factory[]>([]);
  useEffect(() => {
    let live = true;
    apiRequest(FactoriesResponse, `/projects/${projectId}/factories`).then((r) => live && setList(r.factories), () => live && setList([]));
    return () => {
      live = false;
    };
  }, [projectId]);
  if (list.length === 0) return null;
  return (
    <Part title="Factories">
      <ul>
        {list.map((it) => (
          <Line key={it.id} icon="flow" name={it.name} href={projectSettingsPath(projectId, "factories")} />
        ))}
      </ul>
    </Part>
  );
}

/** Something it wants to remember: what it would add, and a yes. */
function Proposal({ proposal, onDone }: { proposal: BrainProposal; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const lines = proposal.diff.split("\n").filter((l) => /^[-+]/.test(l) && l.slice(1).trim());
  const accept = () => {
    setBusy(true);
    setProblem(null);
    notesApi.apply(proposal.id).then(onDone, () => {
      setBusy(false);
      setProblem("That didn't go through. Open the notes to try again.");
    });
  };
  return (
    <div data-proposal={proposal.id} className="flex flex-col gap-3 rounded-lg p-3 rule-box">
      <div className="flex flex-col gap-1">
        <p className="type-ui-emphasis">{noteName(proposal.path)}</p>
        {lines.slice(0, LINES).map((line, at) => (
          <p key={at} className={`type-ui wrap-anywhere ${line.startsWith("-") ? "text-text-secondary line-through" : ""}`}>
            {line.slice(1).replace(/^\s*(?:[-*]|#+)\s+/, "")}
          </p>
        ))}
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" loading={busy} onClick={accept}>
          Add it
        </Button>
        <Button variant="ghost" size="sm" nativeButton={false} render={<a href={notesPath(proposal.projectId ?? "")} />}>
          Look first
        </Button>
      </div>
      {problem && (
        <p role="alert" className="type-caption text-critical-text">
          {problem}
        </p>
      )}
    </div>
  );
}

/** Lines of a change shown before "Look first" is the way to the rest. */
const LINES = 4;
/** Notes and pull requests named here; the rest are where they live. */
const NAMED = 5;
const noteName = (path: string) => path.split("/").at(-1)!.replace(/\.md$/, "");

/** What a project is made of: its folder and repos, what it knows, and what it has under way. */
export function AboutProject({ projectId }: { projectId: string }) {
  const { sessions } = useConversation();
  const { tasks } = useAllTasks();
  const project = useProjects(sessions).find((p) => p.id === projectId);
  const facts = useMemo(() => projectFacts((tasks ?? []).filter((t) => t.projectId === projectId), (project?.repos ?? []).map((it) => it.remote)), [project?.repos, tasks, projectId]);
  const automations = useAutomations({ projectId });
  const { read, reload } = useKnowledge(projectId);
  const waiting = read?.proposals.filter((p) => p.state === "waiting") ?? [];
  const notes = [...(read?.notes ?? [])].sort((a, b) => (b.changedAt ?? "").localeCompare(a.changedAt ?? "")).slice(0, NAMED);

  return (
    <div data-tab="about" data-slot="about-project" className="flex flex-col">
      {project && !project.unsorted && <ContextAsk projectId={projectId} confirmed={project.context?.confirmed ?? true} />}
      <Part title="This project" action={project && !project.unsorted && <IconButton size="icon-sm" icon="add" label="Add a repo" onClick={() => navigate(projectSettingsPath(projectId, "repos"))} />}>
        <dl>
        {project && (
          <Fact label="Folder">
            <span className="truncate type-ui">{`Projects/${project.folder}`}</span>
          </Fact>
        )}
        {facts.repos.length > 0 && (
          <Fact label={facts.repos.length === 1 ? "Repo" : "Repos"}>
            <span className="min-w-0 type-ui wrap-anywhere">{facts.repos.join(", ")}</span>
          </Fact>
        )}
        </dl>
      </Part>
      {project && !project.unsorted && <ProjectAccounts project={project} />}
      <Part
        title="What it knows"
        action={
          <Button variant="link" size="inline" nativeButton={false} render={<a href={notesPath(projectId)} />}>
            Open notes
          </Button>
        }
      >
        {waiting.map((p) => (
          <Proposal key={p.id} proposal={p} onDone={reload} />
        ))}
        {notes.length > 0 && (
          <ul>
            {notes.map((note) => (
              <Line key={note.itemId} icon="document" name={noteName(note.path)} href={notesPath(projectId)} />
            ))}
          </ul>
        )}
        {waiting.length + notes.length === 0 && <p className="type-ui text-text-secondary">{read ? "Nothing yet" : "Unavailable"}</p>}
      </Part>
      <ProjectLimits projectId={projectId} />
      {facts.prs.length > 0 && (
        <Part title="Pull requests">
          <ul>
            {facts.prs.slice(0, NAMED).map(({ task, name, url }) => (
              <Line key={task.id} icon="launch" name={task.title} detail={name} href={url} />
            ))}
          </ul>
        </Part>
      )}
      {project && !project.unsorted && <FactoryLines projectId={projectId} />}
      {automations.length > 0 && (
        <Part title="Automations">
          <ul>
            {automations.map((it) => (
              <Line key={it.id} icon="timer" name={it.title} detail={nextWords(it)} href={AUTOMATIONS_PATH} />
            ))}
          </ul>
        </Part>
      )}
    </div>
  );
}
