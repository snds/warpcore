import { lazy, Suspense, useEffect, useState } from "react";
import { AdaptivePopover, BranchMark, FilterChip, Skeleton, Tooltip, TooltipContent, TooltipDetail, TooltipTrigger } from "@unicron/ui";
import type { TaskRepo } from "@warpcore/contracts";
import { onThisComputer, useProjects } from "../shell/projects";
import { useViewer } from "../shell/status";
import { useToast } from "../shell/toasts";
import type { Account } from "../tasks/repo-picker";
import { repoPath } from "../tasks/task-words";
import { wordsFor } from "./api";
import type { App } from "../settings/connectors/store";
import { standing, standingWords, useBranches } from "./branches";
import { useConversation } from "./conversation-state";

// The lists load when the chip is first opened, not with the app.
const RepoAndBranch = lazy(() => import("./repo-and-branch").then((m) => ({ default: m.RepoAndBranch })));
const AccountMark = lazy(() => import("./repo-account").then((m) => ({ default: m.AccountMark })));
const AddForChat = lazy(() => import("./repo-account").then((m) => ({ default: m.AddForChat })));
const NewRepo = lazy(() => import("../tasks/repo-picker").then((m) => ({ default: m.NewRepoDialog })));

/**
 * A new chat in a project works in the project's repo until the person picks another. Only in the desktop app, where
 * that costs a copy on this computer: a server would start a machine for every first word.
 */
export function useProjectRepo() {
  const { session, sessions, projectId, offerRepo } = useConversation();
  const here = onThisComputer(useViewer());
  const project = useProjects(sessions).find((it) => it.id === projectId);
  const remote = here && !session ? (project?.defaultRepo ?? null) : null;
  const baseRef = project?.repos?.find((it) => it.remote === remote)?.baseRef ?? "main";
  useEffect(() => offerRepo(remote ? { remote, baseRef } : null), [offerRepo, remote, baseRef]);
}

/** Which repo and branch this chat works in (Sean, 2026-12-26: one chip). Its name is the repo's; its mark is where the branch stands. */
export function RepoChip() {
  const { session, partition, projectId, repo, setRepo } = useConversation();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [making, setMaking] = useState<{ startName: string; accounts: Account[] } | null>(null);
  const [adding, setAdding] = useState<App | null>(null);
  /** Whose account its changes go in as, once there are several to tell apart. */
  const [worksAs, setWorksAs] = useState<string | null>(null);
  const here = onThisComputer(useViewer());
  const branches = useBranches(repo);
  // A work chat's words may not reach the agents that work in repos.
  if (partition === "work") return null;

  const pick = (next: TaskRepo | null) => void setRepo(next).catch((err: unknown) => toast("Couldn't change the repo", { description: wordsFor(err) }));
  const full = repo ? repoPath(repo.remote) : null;
  const row = repo ? branches?.branches.find((it) => it.name === repo.baseRef) : undefined;
  const mark = repo ? <BranchMark state={standing(repo.baseRef, branches)} size="sm" aria-hidden /> : undefined;

  const chip = (
    <FilterChip kind="trigger" icon={repo ? undefined : "folder"} mark={mark} keepCase={repo !== null} data-repo-chip="" aria-label={full ? `Repo: ${full}, ${repo!.baseRef}${worksAs ? `, works as ${worksAs}` : ""}` : "Repo: No repo"}>
      {full ? (
        <span className="inline-flex min-w-0 items-center gap-1">
          <span className="truncate">{full.split("/").at(-1)}</span>
          {here && (
            <Suspense fallback={null}>
              <AccountMark repo={repo!} onName={setWorksAs} />
            </Suspense>
          )}
        </span>
      ) : (
        "No repo"
      )}
    </FilterChip>
  );
  return (
    <>
      <Tooltip disabled={!repo || open}>
        <AdaptivePopover open={open} onOpenChange={setOpen} title="Repo" side="top" align="start" trigger={<TooltipTrigger render={chip} />}>
          <Suspense fallback={<Skeleton variant="row" />}>
            <RepoAndBranch
              repo={repo}
              project={projectId}
              onDone={() => setOpen(false)}
              onAddAccount={(app) => {
                setOpen(false);
                setAdding(app);
              }}
              onPick={(next) => {
                setOpen(false);
                pick(next);
              }}
              onNew={(startName, accounts) => {
                setOpen(false);
                setMaking({ startName, accounts });
              }}
            />
          </Suspense>
        </AdaptivePopover>
        {repo && (
          <TooltipContent>
            <TooltipDetail title={full} detail={<>{mark}{repo.baseRef}</>}>
              {[row && standingWords(row), worksAs && `Works as ${worksAs}`].filter(Boolean).join(" · ") || undefined}
            </TooltipDetail>
          </TooltipContent>
        )}
      </Tooltip>
      {adding && (
        <Suspense fallback={null}>
          <AddForChat app={adding} onClose={() => setAdding(null)} />
        </Suspense>
      )}
      {making && (
        <Suspense fallback={null}>
          <NewRepo {...making} work={session?.partition === "work"} onMade={pick} onClose={() => setMaking(null)} />
        </Suspense>
      )}
    </>
  );
}
