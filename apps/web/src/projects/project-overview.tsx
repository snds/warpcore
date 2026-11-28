import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, ListRow, MetaItem, MetaList, SectionHeader } from "@unicron/ui";
import { isTaskEnded, type BrainNotesResponse, type BrainProposal, type TaskView } from "@warpcore/contracts";
import { useConversation } from "../chat/conversation-state";
import { usd } from "../chat/provenance";
import { notesPath } from "../chat/route";
import { notesApi } from "../notes/notes-api";
import { counted, meta } from "../shell/format";
import { useProjects } from "../shell/projects";
import { When } from "../shell/when";
import { useAllTasks } from "../tasks/tasks-state";
import { ContextAsk } from "./context-ask";

/** `snds/lockdown`, from a repository's address. */
export const repoName = (remote: string) => remote.replace(/^[a-z]+:\/\/[^/]+\//i, "").replace(/\.git$/, "");

/** `snds/warpcore #36`, from a pull request's address, or null when it isn't one. */
export function prName(url: string): string | null {
  const match = /^https:\/\/[^/]+\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(url);
  return match ? `${match[1]} #${match[2]}` : null;
}

/** What the overview says of a project's tasks: its repositories, its pull requests newest first, and this month's spend. */
export function projectFacts(tasks: readonly TaskView[], now = new Date()) {
  const repos = [...new Set(tasks.map((t) => t.repo?.remote).filter((r): r is string => !!r).map(repoName))];
  const prs = tasks
    .filter((t) => t.resultUrl && prName(t.resultUrl))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((t) => ({ task: t, name: prName(t.resultUrl!)!, url: t.resultUrl! }));
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  // Each task's spend counts in the month it last moved: near enough for a glance, and Spend has the exact account.
  const spent = tasks.filter((t) => t.updatedAt.slice(0, 7) === month).reduce((sum, t) => sum + (t.spentUsd ?? 0), 0);
  const waiting = tasks.filter((t) => t.state === "needs_you").length;
  const working = tasks.filter((t) => t.state !== "needs_you" && !isTaskEnded(t.state)).length;
  return { repos, prs, spent, waiting, working };
}

/** The project's notes and the changes proposed to them, read when the overview shows. A failed read shows none. */
function useKnowledge(projectId: string) {
  const [read, setRead] = useState<BrainNotesResponse | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    notesApi.notes(projectId).then(
      (r) => live && setRead(r),
      () => live && setRead(null),
    );
    return () => {
      live = false;
    };
  }, [projectId, attempt]);
  return { read, reload: useCallback(() => setAttempt((n) => n + 1), []) };
}

/** One proposed change to Knowledge: the file, what changes (the diff's own lines), and Accept. */
function Proposal({ proposal, onDone }: { proposal: BrainProposal; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const lines = proposal.diff.split("\n").filter((l) => l.startsWith("-") || l.startsWith("+"));
  const accept = () => {
    setBusy(true);
    setProblem(null);
    notesApi.apply(proposal.id).then(onDone, () => {
      setBusy(false);
      setProblem("That didn't go through. Open the notes to try again.");
    });
  };
  return (
    <div data-proposal={proposal.id} className="flex flex-col gap-2 px-3 py-2">
      <p className="type-meta text-text-secondary">{proposal.path}</p>
      <div className="flex flex-col gap-1 type-body">
        {lines.slice(0, 4).map((line, at) => (
          <p key={at} className={line.startsWith("-") ? "text-text-secondary line-through" : "text-text-body"}>
            {line.slice(1)}
          </p>
        ))}
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" loading={busy} onClick={accept}>
          Accept
        </Button>
        <Button variant="ghost" size="sm" nativeButton={false} render={<a href={notesPath(proposal.projectId ?? "")} />}>
          Open notes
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

/**
 * A project chat's Overview (Warpcore canvas, Project: the right panel): the project at a glance. Its
 * name and folder, what waits and runs, its repositories and this month's spend; then the changes
 * proposed to its Knowledge, each with Accept; what it knows; and its pull requests.
 */
export function ProjectOverview({ projectId }: { projectId: string }) {
  const { sessions } = useConversation();
  const { tasks } = useAllTasks();
  const project = useProjects(sessions).find((p) => p.id === projectId);
  const own = useMemo(() => (tasks ?? []).filter((t) => t.projectId === projectId), [tasks, projectId]);
  const facts = useMemo(() => projectFacts(own), [own]);
  const { read, reload } = useKnowledge(projectId);
  const waiting = read?.proposals.filter((p) => p.state === "waiting") ?? [];

  return (
    <div data-slot="project-overview" className="flex flex-col gap-6 pb-6">
      {project && !project.unsorted && (
        <div className="px-3">
          <ContextAsk projectId={projectId} confirmed={project.context?.confirmed ?? true} />
        </div>
      )}
      <div className="flex flex-col gap-3 px-3 pt-1">
        <div className="flex flex-col gap-1">
          <h3 className="type-section-title text-text-body">{project?.name ?? "Project"}</h3>
          {project && <p className="type-meta text-text-secondary">{`Projects/${project.folder}`}</p>}
        </div>
        <MetaList>
          <MetaItem label="Now">{meta(facts.waiting > 0 && `${facts.waiting} waiting`, facts.working > 0 && `${facts.working} running`) || "Quiet"}</MetaItem>
          <MetaItem label="This month">{usd(facts.spent)}</MetaItem>
          {facts.repos.length > 0 && <MetaItem label={facts.repos.length === 1 ? "Repo" : "Repos"}>{facts.repos.join(", ")}</MetaItem>}
        </MetaList>
      </div>

      {waiting.length > 0 && (
        <section aria-labelledby="overview-proposals" className="flex flex-col">
          <SectionHeader id="overview-proposals" title="Proposed changes to Knowledge" count={waiting.length} level={3} />
          {waiting.map((p) => (
            <Proposal key={p.id} proposal={p} onDone={reload} />
          ))}
        </section>
      )}

      <section aria-labelledby="overview-knowledge" className="flex flex-col">
        <SectionHeader
          id="overview-knowledge"
          title="Knowledge"
          level={3}
          action={
            <Button variant="link" size="inline" nativeButton={false} render={<a href={notesPath(projectId)} />}>
              Open notes
            </Button>
          }
        />
        <p className="px-3 type-body text-text-secondary">{read ? (read.notes.length ? `${counted(read.notes.length, "note")} this project knows.` : "Nothing written down yet.") : "Notes aren't available right now."}</p>
      </section>

      {facts.prs.length > 0 && (
        <section aria-labelledby="overview-prs" className="flex flex-col">
          <SectionHeader id="overview-prs" title="Pull requests" count={facts.prs.length} level={3} />
          <div role="list" aria-label="Pull requests">
            {facts.prs.map(({ task, name, url }) => (
              <ListRow key={task.id} role="listitem" size="compact" metaStyle="plain" href={url} title={task.title} meta={name} status={<When at={task.updatedAt} />} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
