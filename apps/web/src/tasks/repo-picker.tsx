import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { AdaptivePopover, Badge, Button, Command, CommandGroup, CommandInput, CommandItem, CommandList, Field, FieldDescription, FieldError, FieldLabel, FilterChip, FilterChipGroup, Icon, TextField } from "@unicron/ui";
import { TaskRepo } from "@warpcore/contracts";
import { NewRepoRequest, NewRepoResponse, ReposHere } from "@warpcore/contracts/this-computer";
import { api, apiRequest } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { OneFieldLayer, useAttempt } from "../chat/list-dialogs";
import { NAME_NEEDED } from "../layout/field-check";
import { meta } from "../shell/format";
import { onThisComputer, useProjects } from "../shell/projects";
import { useViewer } from "../shell/status";

export const NO_REPO = "No repo";
export const REPO_ERROR = "Use an https address outside this server, with no login in it.";
export const BRANCH_ERROR = "That isn't a branch name.";
/** Under the field: work without a repo starts in an empty folder. */
export const NO_REPO_HELP = "Optional. Without one, it starts in an empty folder.";
const RECENT = 5;
const NONE: readonly TaskRepo[] = [];

type Choice = TaskRepo & { work?: boolean };
export type Account = ReposHere["accounts"][number];

const github = (repo: string) => `https://github.com/${repo}`;
/** A repo as people say it: `snds/lockdown` on GitHub, with the site's name anywhere else. */
export const repoName = (remote: string) => remote.trim().replace(/^https:\/\/(github\.com\/)?/i, "").replace(/\/$/, "").replace(/\.git$/, "");
const keyOf = (remote: string) => repoName(remote).toLowerCase();

/** What was typed, as an address: one pasted whole, GitHub's SSH one, or `owner/name`. Null when it's only words to look for. */
export function typedRepo(text: string): string | null {
  const typed = text.trim();
  const short = /^(?:git@github\.com:|(?:www\.)?github\.com\/)?([A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100})$/.exec(typed)?.[1];
  const address = short ? github(short) : typed;
  return TaskRepo.shape.remote.safeParse(address).success ? address : null;
}

/** Repos to pick from, each once, the likeliest first: the project's own, the last ones used, this computer's, then other projects'. */
function useRepoChoices(project: string | null, without: readonly TaskRepo[]) {
  const { sessions } = useConversation();
  const projects = useProjects(sessions);
  const here = onThisComputer(useViewer());
  const [recent, setRecent] = useState<TaskRepo[]>([]);
  const [found, setFound] = useState<ReposHere>({ repos: [], accounts: [] });
  useEffect(() => {
    let live = true;
    // Either can fail: the other's repos are still there to pick, and an address can be typed.
    api.tasks().then((r) => live && setRecent(r.tasks.flatMap((t) => (t.repo ? [t.repo] : []))), () => {});
    if (here) apiRequest(ReposHere, "/this-computer/tools/repos").then((r) => live && setFound(r), () => {});
    return () => void (live = false);
  }, [here]);

  const groups = useMemo(() => {
    const work = new Set(found.repos.filter((it) => it.kind === "work").map((it) => it.repo.toLowerCase()));
    const seen = new Set(without.map((it) => keyOf(it.remote)));
    const once = (repos: readonly TaskRepo[], most = Infinity): Choice[] => {
      const left: Choice[] = [];
      for (const it of repos) {
        const key = keyOf(it.remote);
        if (left.length >= most || seen.has(key)) continue;
        seen.add(key);
        left.push({ ...it, work: work.has(key) });
      }
      return left;
    };
    return [
      { heading: "In this project", repos: once(projects.find((p) => p.id === project)?.repos ?? []) },
      { heading: "Recent", repos: once(recent, RECENT) },
      { heading: "On this computer", repos: once(found.repos.map((it) => ({ remote: github(it.repo), baseRef: it.branch }))) },
      { heading: "Other projects", repos: once(projects.flatMap((p) => p.repos ?? [])) },
      // Without a computer to look on, a longer past is the next best list.
      { heading: "Earlier", repos: once(recent) },
    ];
  }, [projects, project, without, recent, found]);
  return { groups, accounts: found.accounts };
}

export function RepoList({ project, without = NONE, none, value, chosen: first, onPick, onNew }: { project: string | null; without?: readonly TaskRepo[]; none: boolean; value: string; /** Stands first, in place of the picked repo's own row. */ chosen?: ReactNode; onPick: (repo: TaskRepo | null) => void; onNew: (name: string, accounts: Account[]) => void }) {
  const [query, setQuery] = useState("");
  const { groups, accounts } = useRepoChoices(project, without);
  const words = query.trim().toLowerCase();
  const address = typedRepo(query);
  const wrong = !address && /:\/\/|@/.test(words);
  const find = address ? keyOf(address) : words;
  const added = address !== null && without.some((it) => keyOf(it.remote) === keyOf(address));
  const chosen = keyOf(value);
  const shown = groups.map((g) => ({ ...g, repos: g.repos.filter((it) => keyOf(it.remote).includes(find) && !(first && !words && keyOf(it.remote) === chosen)) })).filter((g) => g.repos.length > 0);
  const listed = shown.some((g) => g.repos.some((it) => keyOf(it.remote) === find));
  return (
    // Filtered here, not by the command list, so New repo and No repo stay first.
    <Command label="Repo" shouldFilter={false}>
      <CommandInput aria-label="Find a repo" placeholder="Find one, or paste an address" autoCapitalize="off" spellCheck={false} value={query} onValueChange={setQuery} />
      <CommandList>
        {!words && first}
        <CommandGroup>
          {address && !listed && !added && (
            <CommandItem value="typed" onSelect={() => onPick({ remote: address, baseRef: "main" })}>
              <Icon name="link" />
              <span className="min-w-0 flex-1 truncate">{`Use ${repoName(address)}`}</span>
            </CommandItem>
          )}
          {accounts.length > 0 && !address && !wrong && (
            <CommandItem value="new" onSelect={() => onNew(query.trim(), accounts)}>
              <Icon name="add" />
              <span className="min-w-0 flex-1 truncate">{words ? `New repo “${query.trim()}”` : "New repo"}</span>
            </CommandItem>
          )}
          {none && !words && (
            <CommandItem value="none" onSelect={() => onPick(null)} aria-current={value === "" ? "true" : undefined}>
              <Icon name="folder" />
              <span className="min-w-0 flex-1 truncate">{NO_REPO}</span>
              {value === "" && <Icon name="checkmark" size="sm" />}
            </CommandItem>
          )}
        </CommandGroup>
        {shown.map(({ heading, repos }) => (
          <CommandGroup key={heading} heading={heading}>
            {repos.map(({ work, ...it }) => {
              const on = keyOf(it.remote) === chosen;
              return (
                <CommandItem key={it.remote} value={it.remote} onSelect={() => onPick(it)} aria-current={on ? "true" : undefined}>
                  <Icon name="git--repo" />
                  <span className="min-w-0 flex-1 truncate">{repoName(it.remote)}</span>
                  {work && <Badge>Work</Badge>}
                  {on && <Icon name="checkmark" size="sm" />}
                </CommandItem>
              );
            })}
          </CommandGroup>
        ))}
        {words && shown.length === 0 && (added || !address) && (
          <p role="status" className="px-3 py-2 type-caption text-muted-foreground">
            {added ? "It's already here." : wrong ? REPO_ERROR : "No repo by that name. Paste its address to use it."}
          </p>
        )}
      </CommandList>
    </Command>
  );
}

const WHO_SEES = [
  { value: "private", label: "Private" },
  { value: "public", label: "Public" },
] as const;
const KIND_WORDS = { personal: "Personal", work: "Work" } as const;
export const REPO_NAME_ERROR = "Use letters, numbers, dots, dashes, and underscores.";

/** New repo: a name, whose it is when there's a choice, and who can see it. Create makes it on GitHub. */
export function NewRepoDialog({ startName, accounts, work, onMade, onClose }: { startName: string; accounts: Account[]; work: boolean; onMade: (repo: TaskRepo) => void; onClose: () => void }) {
  // GitHub turns spaces into dashes, so it shows the name it will have.
  const asName = (text: string) => text.replace(/\s+/g, "-");
  const [name, setName] = useState(asName(startName));
  const [login, setLogin] = useState((accounts.find((it) => (it.kind === "work") === work) ?? accounts[0]!).login);
  const [sees, setSees] = useState<string>("private");
  const { problem, busy, attempt } = useAttempt(onClose);
  const bad = !NewRepoRequest.shape.name.safeParse(name).success;
  return (
    <OneFieldLayer
      title="New repo"
      description="Your new repo is created on GitHub with a README."
      changed={name !== asName(startName)}
      busy={busy}
      problem={problem}
      missing={bad}
      saveLabel="Create"
      onSave={() =>
        void attempt(async () => {
          const made = await apiRequest(NewRepoResponse, "/this-computer/tools/repos", { login, name, private: sees === "private" });
          onMade({ remote: github(made.repo), baseRef: made.branch });
        })
      }
      onClose={onClose}
    >
      {(asked) => (
        <>
          <TextField label="Name" autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={100} disabled={busy} value={name} error={asked && bad ? (name ? REPO_NAME_ERROR : NAME_NEEDED) : undefined} onChange={(e) => setName(asName(e.target.value))} />
          {accounts.length > 1 && (
            <FilterChipGroup label="Account" type="single" value={login} onValueChange={(next) => next && setLogin(next)}>
              {accounts.map((it) => (
                <FilterChip key={it.login} value={it.login} keepCase disabled={busy}>
                  {meta(it.login, it.kind && KIND_WORDS[it.kind])}
                </FilterChip>
              ))}
            </FilterChipGroup>
          )}
          <FilterChipGroup label="Who can see it" type="single" value={sees} onValueChange={(next) => next && setSees(next)}>
            {WHO_SEES.map((it) => (
              <FilterChip key={it.value} value={it.value} disabled={busy}>
                {it.label}
              </FilterChip>
            ))}
          </FilterChipGroup>
        </>
      )}
    </OneFieldLayer>
  );
}

/**
 * Which repo something works in: a task, an automation, a project. It looks like a field and opens a list, in a popover (a sheet on a phone), so nobody
 * has to remember an address. One that isn't listed can be typed, and on one computer a new one can be made.
 */
export function RepoPicker({
  value,
  project,
  work = false,
  without = NONE,
  empty = NO_REPO,
  required = false,
  helper,
  error,
  disabled = false,
  onChange,
}: {
  value: string;
  /** The project it's for: that one's repos come first. */
  project: string | null;
  /** It's for the work side, so a new repo starts in the work account. */
  work?: boolean;
  /** Repos already taken, left out of the list. */
  without?: readonly TaskRepo[];
  /** What the field says with none picked. */
  empty?: string;
  /** Leaves out the "No repo" row. */
  required?: boolean;
  helper?: string;
  error?: string;
  disabled?: boolean;
  onChange: (repo: TaskRepo | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [making, setMaking] = useState<{ name: string; accounts: Account[] } | null>(null);
  const labelId = useId();
  const valueId = useId();
  const helperId = useId();
  return (
    <Field>
      <FieldLabel id={labelId}>Repo</FieldLabel>
      <AdaptivePopover
        open={open}
        onOpenChange={setOpen}
        title="Repo"
        align="start"
        trigger={
          <Button type="button" variant="outline" block disabled={disabled} aria-haspopup="dialog" aria-labelledby={`${labelId} ${valueId}`} aria-invalid={error ? true : undefined} aria-describedby={(error ?? helper) ? helperId : undefined}>
            <span id={valueId} className="min-w-0 flex-1 truncate text-left">
              {value ? repoName(value) : empty}
            </span>
            <Icon name="chevron--down" data-icon="inline-end" />
          </Button>
        }
      >
        <RepoList
          project={project}
          without={without}
          none={!required}
          value={value}
          onPick={(repo) => {
            onChange(repo);
            setOpen(false);
          }}
          onNew={(name, accounts) => {
            setOpen(false);
            setMaking({ name, accounts });
          }}
        />
      </AdaptivePopover>
      {error ? <FieldError id={helperId}>{error}</FieldError> : helper && <FieldDescription id={helperId}>{helper}</FieldDescription>}
      {making && (
        // Drawn over the page, but still inside the form it was opened from: its Create and its Enter are its own.
        <div className="contents" onSubmit={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === "Enter" && e.stopPropagation()}>
          <NewRepoDialog startName={making.name} accounts={making.accounts} work={work} onMade={onChange} onClose={() => setMaking(null)} />
        </div>
      )}
    </Field>
  );
}
