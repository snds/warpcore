import { useEffect, useRef, useState } from "react";
import { Banner, Button, DropdownMenuItem, FieldRow, FilterChip, FilterChipGroup, Icon, ListRow, SectionHeader, Skeleton, TextField, ToggleRow } from "@unicron/ui";
import { TaskRepo, type DownloadSourceView, type Project, type ProjectNotify, type UpdateProjectRequest } from "@warpcore/contracts";
import { api } from "../chat/api";
import { settingsPath } from "../chat/route";
import { navigate } from "../shell/navigation";
import { projectsChanged } from "../shell/projects";
import { useToast, useUndoToast } from "../shell/toasts";
import { wordsFor } from "../tasks/task-block";

/** One change to the project, then every list that shows it reads it again. A failure says why. */
function useProjectChange(project: Project) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const change = async (next: UpdateProjectRequest): Promise<boolean> => {
    setBusy(true);
    setProblem(null);
    try {
      await api.updateProject(project.id, next);
      projectsChanged();
      return true;
    } catch (err) {
      setProblem(wordsFor(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, change };
}

/** `github.com/snds/warpcore`: the address as people say it, without the scheme or `.git`. */
export const repoWords = (remote: string) => remote.replace(/^https:\/\//, "").replace(/\.git$/, "");

/**
 * Repos and folders (coverage canvas, Project Settings): the repos its tasks work in, one of them the default a new
 * task starts in when it names none, then the folder each computer keeps its files in.
 */
export function ProjectRepos({ project }: { project: Project }) {
  const repos = project.repos ?? [];
  const { busy, problem, change } = useProjectChange(project);
  const undoToast = useUndoToast();
  const [address, setAddress] = useState("");
  const [branch, setBranch] = useState("main");
  const parsed = TaskRepo.safeParse({ remote: address.trim(), baseRef: branch.trim() || "main" });
  const typed = address.trim() !== "";
  const add = async () => {
    if (!parsed.success) return;
    const first = repos.length === 0;
    if (await change({ repos: [...repos, parsed.data], ...(first ? { defaultRepo: parsed.data.remote } : {}) })) {
      setAddress("");
      setBranch("main");
    }
  };
  return (
    <div className="flex flex-col gap-6">
      {problem && <Banner tone="critical" size="compact" body={problem} />}
      <div className="flex flex-col gap-3">
        <SectionHeader title="Repos" />
        {repos.length > 0 ? (
          <ul role="list" aria-label="This project's repos">
            {repos.map((repo) => {
              const isDefault = repo.remote === project.defaultRepo;
              return (
                <ListRow
                  key={repo.remote}
                  role="listitem"
                  metaStyle="plain"
                  leading={<Icon name="git--repo" />}
                  title={repoWords(repo.remote)}
                  meta={isDefault ? `${repo.baseRef} · default for new tasks` : repo.baseRef}
                  menuLabel={`${repoWords(repo.remote)} actions`}
                  menu={
                    <>
                      {!isDefault && (
                        <DropdownMenuItem disabled={busy} onClick={() => void change({ defaultRepo: repo.remote })}>
                          <Icon name="checkmark" />
                          Make default
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem
                        disabled={busy}
                        onClick={() => {
                          // Undo puts back the list and the default as they were.
                          const before = { repos, defaultRepo: project.defaultRepo ?? null };
                          void change({ repos: repos.filter((r) => r.remote !== repo.remote) }).then(
                            (ok) => ok && undoToast({ what: `Removed ${repoWords(repo.remote)}`, undo: () => void change(before) }),
                          );
                        }}
                      >
                        <Icon name="trash-can" />
                        Remove
                      </DropdownMenuItem>
                    </>
                  }
                />
              );
            })}
          </ul>
        ) : (
          <p className="type-body text-muted-foreground">No repos yet. Tasks here start in an empty folder unless they name one.</p>
        )}
        <form
          aria-label="Add a repo"
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          <div className="min-w-0 flex-[3_1_16rem]">
            <TextField
              label="Repo address"
              aria-label="Repo address"
              placeholder="https://github.com/…"
              autoComplete="off"
              value={address}
              disabled={busy}
              invalid={typed && !parsed.success}
              error={typed && !parsed.success ? "An https address, and a branch name." : undefined}
              onChange={(event) => setAddress(event.target.value)}
            />
          </div>
          <div className="min-w-0 flex-[1_1_8rem]">
            <TextField label="Branch" autoComplete="off" value={branch} disabled={busy} onChange={(event) => setBranch(event.target.value)} />
          </div>
          <Button type="submit" variant="secondary" loading={busy} disabled={!parsed.success} focusableWhenDisabled disabledReason={parsed.success ? undefined : "Type a repo's https address first."}>
            Add
          </Button>
        </form>
        {repos.length > 0 && <p className="type-caption text-muted-foreground">New tasks here start in the default repo unless they name another.</p>}
      </div>
      <div className="flex flex-col gap-3">
        <SectionHeader title="Folder" />
        <FieldRow label="Folder" description="Each computer keeps this project's files here, in its own Projects folder.">
          {`Projects/${project.folder}`}
        </FieldRow>
      </div>
    </div>
  );
}

/** Whether a download source can be used here: one with no projects listed is for every project. */
export const sourceOn = (source: Pick<DownloadSourceView, "projects">, name: string) => source.projects.length === 0 || source.projects.includes(name);

/**
 * The projects a source is for, once it's switched on or off here. Turning off one that was for every project
 * leaves it for every other project the person has.
 */
export function sourceProjects(source: Pick<DownloadSourceView, "projects">, name: string, on: boolean, everyName: readonly string[]): string[] {
  if (on) {
    if (source.projects.length === 0) return [];
    const next = [...new Set([...source.projects, name])];
    // On for every project again: say so as "every project", so ones made later get it too.
    return everyName.length > 0 && everyName.every((n) => next.includes(n)) ? [] : next;
  }
  const from = source.projects.length === 0 ? everyName : source.projects;
  return from.filter((n) => n !== name);
}

/**
 * Connectors (coverage canvas, Project Settings): what its tasks reach outside Warpcore. Linear files its new
 * tasks when the server mirrors there; each download source is on or off for this project.
 */
export function ProjectConnectors({ project, everyName }: { project: Project; everyName: readonly string[] }) {
  const { busy, problem, change } = useProjectChange(project);
  const [sources, setSources] = useState<DownloadSourceView[] | null>(null);
  const [sourceProblem, setSourceProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.sources().then(
      (r) => live && setSources(r.sources),
      (err) => live && setSourceProblem(wordsFor(err)),
    );
    return () => {
      live = false;
    };
  }, []);
  const flip = async (source: DownloadSourceView, on: boolean) => {
    setSaving(source.id);
    setSourceProblem(null);
    try {
      const next = await api.updateSource(source.id, { projects: sourceProjects(source, project.name, on, everyName) });
      setSources((list) => list?.map((s) => (s.id === next.id ? next : s)) ?? null);
    } catch (err) {
      setSourceProblem(wordsFor(err));
    } finally {
      setSaving(null);
    }
  };
  const linear = project.linear ?? true;
  return (
    <div className="flex flex-col gap-6">
      {(problem || sourceProblem) && <Banner tone="critical" size="compact" body={problem ?? sourceProblem!} />}
      <div className="flex flex-col gap-3">
        <SectionHeader title="Linear" />
        <ToggleRow
          label="File new tasks in Linear"
          description="When this server sends tasks there. Ones already filed keep following."
          checked={linear}
          disabled={busy}
          onCheckedChange={(on) => void change({ linear: on })}
        />
      </div>
      <div className="flex flex-col gap-3">
        <SectionHeader title="Download sources" />
        {sources === null && !sourceProblem ? (
          <Skeleton variant="row" />
        ) : sources?.length ? (
          sources.map((source) => {
            const on = sourceOn(source, project.name);
            return (
              <ToggleRow
                key={source.id}
                label={source.name}
                description={`${source.projects.length === 0 ? "Every project" : on ? "This project and others you picked" : "Off for this project"} · ${repoWords(source.url)}`}
                checked={on}
                disabled={saving === source.id}
                onCheckedChange={(next) => void flip(source, next)}
              />
            );
          })
        ) : (
          sources && <p className="type-body text-muted-foreground">No download sources yet.</p>
        )}
        <div>
          <Button variant="ghost" size="sm" onClick={() => navigate(settingsPath("tasks"))}>
            Manage sources
          </Button>
        </div>
      </div>
    </div>
  );
}

const NOTIFY: { value: ProjectNotify; label: string; says: string }[] = [
  { value: "needs_you", label: "Needs you", says: "A toast when a task here starts to wait on you." },
  { value: "needs_you_and_done", label: "Needs you and done", says: "That, and a toast when a task here finishes." },
  { value: "nothing", label: "Nothing", says: "No toasts. Home and the needs-you mark still show what waits." },
];

/** Notifications (coverage canvas, Project Settings): what this project tells the person about, as a toast. */
export function ProjectNotifications({ project }: { project: Project }) {
  const { busy, problem, change } = useProjectChange(project);
  const toast = useToast();
  // Quick changes say "saved" once, not once per press.
  const lastSaid = useRef(0);
  const [value, setValue] = useState<ProjectNotify>(project.notify ?? "needs_you");
  useEffect(() => setValue(project.notify ?? "needs_you"), [project.notify]);
  const picked = NOTIFY.find((n) => n.value === value)!;
  return (
    <div className="flex flex-col gap-3">
      {problem && <Banner tone="critical" size="compact" body={problem} />}
      <FilterChipGroup
        label="Tell me when"
        value={value}
        onValueChange={(next) => {
          const before = value;
          setValue(next as ProjectNotify);
          void change({ notify: next as ProjectNotify }).then((ok) => {
            if (!ok) return setValue(before);
            if (Date.now() - lastSaid.current > 4000) toast("Notifications saved");
            lastSaid.current = Date.now();
          });
        }}
      >
        {NOTIFY.map((n) => (
          <FilterChip key={n.value} value={n.value} disabled={busy}>
            {n.label}
          </FilterChip>
        ))}
      </FilterChipGroup>
      <p aria-live="polite" className="type-body text-muted-foreground">
        {picked.says}
      </p>
    </div>
  );
}
