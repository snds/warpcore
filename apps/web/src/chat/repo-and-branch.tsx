import { useState } from "react";
import { BranchMark, Command, CommandGroup, CommandInput, CommandItem, CommandList, Icon } from "@unicron/ui";
import { TaskRepo } from "@warpcore/contracts";
import { type Account, RepoList } from "../tasks/repo-picker";
import { repoPath } from "../tasks/task-words";
import { useWorksAs, WorkAsList, WorksAsRow } from "./repo-account";
import type { App } from "../settings/connectors/store";
import { useConversation } from "./conversation-state";
import { standing, standingWords, useBranches } from "./branches";

/** The repo chip's list. The picked repo stands first and leads to its branches; any other is picked in one press. */
export function RepoAndBranch({ repo, project, onPick, onNew, onDone, onAddAccount }: { repo: TaskRepo | null; project: string | null; onDone: () => void; onAddAccount: (app: App) => void; onPick: (repo: TaskRepo | null) => void; onNew: (name: string, accounts: Account[]) => void }) {
  const [branching, setBranching] = useState(false);
  const [picking, setPicking] = useState(false);
  const branches = useBranches(repo);
  const at = useWorksAs(repo);
  // A pick belongs to a chat, so a chat not started yet has none to make.
  const { session } = useConversation();
  if (repo && picking) return <WorkAsList repo={repo} onBack={() => setPicking(false)} onDone={onDone} onAdd={onAddAccount} />;
  if (repo && branching) return <BranchList repo={repo} onBack={() => setBranching(false)} onPick={(baseRef) => onPick({ ...repo, baseRef })} />;
  return (
    <RepoList
      project={project}
      none
      value={repo?.remote ?? ""}
      onPick={onPick}
      onNew={onNew}
      chosen={
        repo && (
          <>
            <CommandGroup>
            <CommandItem value="chosen" aria-current="true" aria-label={`${repoPath(repo.remote)}, ${repo.baseRef}. Pick a branch`} onSelect={() => setBranching(true)}>
              <BranchMark state={standing(repo.baseRef, branches)} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{repoPath(repo.remote)}</span>
              <span className="flex min-w-0 shrink items-center gap-1 text-text-secondary">
                <span className="truncate">{repo.baseRef}</span>
                <Icon name="chevron--right" size="sm" />
              </span>
            </CommandItem>
          </CommandGroup>
          {at && session && <WorksAsRow at={at} onOpen={() => setPicking(true)} />}
          </>
        )
      }
    />
  );
}

function BranchList({ repo, onBack, onPick }: { repo: TaskRepo; onBack: () => void; onPick: (branch: string) => void }) {
  const [query, setQuery] = useState("");
  const branches = useBranches(repo);
  const words = query.trim();
  const known = branches?.branches ?? [{ name: repo.baseRef, state: standing(repo.baseRef, null), ahead: 0, behind: 0, pull: null } as const];
  const shown = known.filter((it) => it.name.toLowerCase().includes(words.toLowerCase()));
  // One the list doesn't have, such as on a server, which can't look.
  const typed = words !== "" && !known.some((it) => it.name === words) && TaskRepo.shape.baseRef.safeParse(words).success;
  return (
    // Filtered here, not by the command list, so the way back stays first.
    <Command label={`Branches of ${repoPath(repo.remote)}`} shouldFilter={false}>
      <CommandInput autoFocus aria-label="Find a branch" placeholder="Find a branch" autoCapitalize="off" spellCheck={false} value={query} onValueChange={setQuery} />
      <CommandList>
        <CommandGroup>
          <CommandItem value="back" onSelect={onBack} aria-label={`Back to repos, from ${repoPath(repo.remote)}`}>
            <Icon name="arrow--left" />
            <span className="min-w-0 flex-1 truncate type-ui-emphasis">{repoPath(repo.remote)}</span>
          </CommandItem>
          {shown.map((it) => {
            const on = it.name === repo.baseRef;
            const said = standingWords(it as Parameters<typeof standingWords>[0]);
            return (
              <CommandItem key={it.name} value={`branch ${it.name}`} onSelect={() => onPick(it.name)} aria-current={on ? "true" : undefined}>
                <BranchMark state={it.state} aria-hidden />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{it.name}</span>
                  {said && <span className="truncate type-caption text-text-secondary">{said}</span>}
                </span>
                {on && <Icon name="checkmark" size="sm" />}
              </CommandItem>
            );
          })}
          {typed && (
            <CommandItem value="typed" onSelect={() => onPick(words)}>
              <Icon name="add" />
              <span className="min-w-0 flex-1 truncate">{`Use “${words}”`}</span>
            </CommandItem>
          )}
        </CommandGroup>
        {shown.length === 0 && !typed && (
          <p role="status" className="px-3 py-2 type-caption text-muted-foreground">
            No branch by that name
          </p>
        )}
      </CommandList>
    </Command>
  );
}
