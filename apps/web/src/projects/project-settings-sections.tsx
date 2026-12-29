import { useEffect, useId, useRef, useState } from "react";
import { Banner, Button, DropdownMenuItem, FieldRow, FieldRowValue, FilterChip, FilterChipGroup, Icon, type IconName, ListRow, NativeSelect, NativeSelectOption, RadioGroup, RadioRow, SectionHeader, Skeleton, TextField, ToggleRow } from "@unicron/ui";
import {
  DeviceFolder,
  TaskRepo,
  type ContextItem,
  type ContextKind,
  type ContextReach,
  type DownloadSourceView,
  type Project,
  type ProjectContextResponse,
  type ProjectContextSetting,
  type ProjectNotify,
  type UpdateProjectRequest,
} from "@warpcore/contracts";
import { api } from "../chat/api";
import { settingsPath } from "../chat/route";
import { navigate } from "../shell/navigation";
import { onThisComputer, projectsChanged } from "../shell/projects";
import { useViewer } from "../shell/status";
import { useToast, useUndoToast } from "../shell/toasts";
import { BRANCH_ERROR, RepoPicker } from "../tasks/repo-picker";
import { wordsFor } from "../tasks/task-block";
import { ProjectAccounts } from "./project-accounts";
import { useFieldCheck } from "../layout/field-check";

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
  const parsed = TaskRepo.safeParse({ remote: address, baseRef: branch.trim() || "main" });
  const formId = useId();
  const { asked, pass } = useFieldCheck(formId);
  const add = async () => {
    if (!pass(parsed.success) || !parsed.success) return;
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
                  meta={isDefault ? `${repo.baseRef} · new chats start here` : repo.baseRef}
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
          <p className="type-body text-muted-foreground">No repos yet. If you don't pick one, work here starts in an empty folder.</p>
        )}
        <form
          id={formId}
          aria-label="Add a repo"
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          <div className="min-w-0 flex-[3_1_16rem]">
            <RepoPicker
              value={address}
              project={project.id}
              work={project.partition === "work"}
              without={repos}
              empty="None picked"
              required
              disabled={busy}
              error={asked && !address ? "Pick a repo." : undefined}
              onChange={(repo) => {
                setAddress(repo?.remote ?? "");
                setBranch(repo?.baseRef ?? "main");
              }}
            />
          </div>
          {address && (
            <div className="min-w-0 flex-[1_1_8rem]">
              <TextField label="Branch" autoComplete="off" value={branch} disabled={busy} error={parsed.success ? undefined : BRANCH_ERROR} onChange={(event) => setBranch(event.target.value)} />
            </div>
          )}
          <Button type="submit" variant="secondary" loading={busy}>
            Add
          </Button>
        </form>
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
 * Connectors (coverage canvas, Project Settings): what its work reaches outside Warpcore. Linear files its new
 * work when the server mirrors there; on a server, each download source is on or off for this project.
 */
export function ProjectConnectors({ project, everyName }: { project: Project; everyName: readonly string[] }) {
  const { busy, problem, change } = useProjectChange(project);
  const [sources, setSources] = useState<DownloadSourceView[] | null>(null);
  const [sourceProblem, setSourceProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  // On one computer, agents reach npm and nothing else: there are no sources to choose.
  const viewer = useViewer();
  const onServer = Boolean(viewer) && !onThisComputer(viewer);
  useEffect(() => {
    if (!onServer) return;
    let live = true;
    api.sources().then(
      (r) => live && setSources(r.sources),
      (err) => live && setSourceProblem(wordsFor(err)),
    );
    return () => {
      live = false;
    };
  }, [onServer]);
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
      <ProjectAccounts project={project} />
      <div className="flex flex-col gap-3">
        <SectionHeader title="Linear" />
        <ToggleRow
          label="File work in Linear"
          description="This needs a server connected to Linear. Issues already filed stay up to date."
          checked={linear}
          disabled={busy}
          onCheckedChange={(on) => void change({ linear: on })}
        />
      </div>
      {onServer && (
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
            <Button variant="ghost" size="sm" onClick={() => navigate(settingsPath("connectors"))}>
              Manage sources
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

const NOTIFY: { value: ProjectNotify; label: string; says: string }[] = [
  { value: "needs_you", label: "Work needs you", says: "A toast when work here starts to wait on you." },
  { value: "needs_you_and_done", label: "Work needs you or is done", says: "That, and a toast when work here finishes." },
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

/** What each part of a context folder is, in a few words, with its glyph. */
const INSIDE: Record<ContextItem["role"], { icon: IconName; what: string }> = {
  context: { icon: "idea", what: "Instructions and memory" },
  handoff: { icon: "history", what: "Handoff" },
  agents: { icon: "document", what: "Agent instructions" },
  artifacts: { icon: "gui", what: "Artifacts" },
  briefs: { icon: "document", what: "Resume briefs" },
};

/** The one line under the folder that says where it can be read from, when that isn't simply here. */
const REACH: Partial<Record<ContextReach, { tone: "info" | "warning"; body: string }>> = {
  elsewhere: { tone: "info", body: "This folder is on one of your computers. The server reads it when that computer is on." },
  missing: { tone: "warning", body: "This folder was moved or renamed in the workspace. Pick it again." },
  no_workspace: { tone: "info", body: "The server has no copy of your workspace yet, so it can't show what's inside." },
};

/**
 * Context (import canvas, decisions 4, 17 and 19): where this project's memory, handoff and artifacts live,
 * separate from its repos. A workspace project folder in Synapse, any folder on a paired computer, or Warpcore's
 * default folder on the server, which is where every project starts.
 */
export function ProjectContextSection({ project }: { project: Project }) {
  const { busy, problem, change } = useProjectChange(project);
  const toast = useToast();
  const [moving, setMoving] = useState(false);
  const [view, setView] = useState<ProjectContextResponse | null>(null);
  const [folders, setFolders] = useState<string[]>([]);
  const [loadProblem, setLoadProblem] = useState<string | null>(null);
  const current = project.context ?? { kind: "default" as const, path: null, confirmed: false };
  const [kind, setKind] = useState<ContextKind>(current.kind);
  const [path, setPath] = useState(current.kind === "folder" ? (current.path ?? "") : "");
  const [picked, setPicked] = useState(current.kind === "workspace" ? (current.path ?? "") : "");
  useEffect(() => {
    setKind(current.kind);
    if (current.kind === "folder") setPath(current.path ?? "");
    if (current.kind === "workspace") setPicked(current.path ?? "");
  }, [current.kind, current.path]);
  useEffect(() => {
    let live = true;
    Promise.all([api.projectContext(project.id), api.workspaceFolders()]).then(
      ([v, f]) => {
        if (!live) return;
        setView(v);
        setFolders(f.folders);
      },
      (err) => live && setLoadProblem(wordsFor(err)),
    );
    return () => {
      live = false;
    };
  }, [project.id, current.kind, current.path]);

  const typedFolder = DeviceFolder.safeParse(path);
  const save = (next: ProjectContextSetting) => void change({ context: next });
  // Leaving the Warpcore default for a workspace folder brings what's already here along (copied, nothing overwritten).
  const toWorkspace = (folder: string) => {
    if (current.kind !== "default") return save({ kind: "workspace", path: folder });
    setMoving(true);
    api.moveContext(project.id, folder).then(
      (r) => {
        setView(r);
        projectsChanged();
        const kept = r.moved.keptBoth ? `, ${r.moved.keptBoth} kept both` : "";
        toast(`Moved ${r.moved.copied} ${r.moved.copied === 1 ? "file" : "files"} to ${folder}${kept}`);
      },
      (err) => setLoadProblem(wordsFor(err)),
    ).finally(() => setMoving(false));
  };
  const pickKind = (next: ContextKind) => {
    setKind(next);
    // The default needs nothing more, so it's saved at once; the others save when their folder is picked.
    if (next === "default" && current.kind !== "default") save({ kind: "default" });
    if (next === "workspace" && picked) toWorkspace(picked);
  };
  const workspace = view?.workspace ?? false;
  const reach = view && REACH[view.reach];

  return (
    <div className="flex flex-col gap-6">
      {(problem || loadProblem) && <Banner tone="critical" size="compact" body={problem ?? loadProblem!} />}
      <div className="flex flex-col gap-3">
        <SectionHeader title="Context folder" />
        <p className="type-body text-muted-foreground">Where this project's memory, handoff and artifacts live. Separate from its repos.</p>
        <RadioGroup aria-label="Context folder" value={kind} onValueChange={(v) => pickKind(v as ContextKind)}>
          <RadioRow
            value="workspace"
            disabled={busy || (!workspace && current.kind !== "workspace")}
            label="Workspace project"
            description={workspace ? "A project folder in your Synapse workspace" : "Connect Synapse to use it"}
          />
          <RadioRow value="folder" disabled={busy} label="Folder" description="Any folder on a computer you paired" />
          <RadioRow value="default" disabled={busy} label="Warpcore default" description="Warpcore keeps it on the server until Synapse is connected" />
        </RadioGroup>
        {kind === "workspace" && workspace && (
          <div className="flex flex-col gap-1">
            <label className="type-caption text-muted-foreground" htmlFor="context-workspace-folder">
              Project folder
            </label>
            <NativeSelect
              id="context-workspace-folder"
              value={picked}
              disabled={busy || moving}
              onChange={(e) => {
                setPicked(e.target.value);
                if (e.target.value) toWorkspace(e.target.value);
              }}
            >
              <NativeSelectOption value="">Pick a folder</NativeSelectOption>
              {folders.map((f) => (
                <NativeSelectOption key={f} value={f}>
                  {f}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        )}
        {kind === "folder" && (
          <form
            aria-label="Context folder path"
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (typedFolder.success) save({ kind: "folder", path: typedFolder.data });
            }}
          >
            <div className="min-w-0 flex-[3_1_16rem]">
              <TextField
                label="Folder path"
                placeholder="/Users/you/Projects/notes"
                autoComplete="off"
                value={path}
                disabled={busy}
                invalid={path.trim() !== "" && !typedFolder.success}
                error={path.trim() !== "" && !typedFolder.success ? "A full path on that computer." : undefined}
                onChange={(e) => setPath(e.target.value)}
              />
            </div>
            <Button type="submit" variant="secondary" loading={busy} disabled={!typedFolder.success || (current.kind === "folder" && current.path === typedFolder.data)}>
              Save
            </Button>
          </form>
        )}
        {view && kind === current.kind && (
          <FieldRow label="Saved in" description={current.confirmed && view.context.kind !== "default" ? "You picked this folder." : undefined}>
            <FieldRowValue truncate="wrap">
              <span className="type-code-inline">{view.shown}</span>
            </FieldRowValue>
          </FieldRow>
        )}
        {reach && kind === current.kind && <Banner tone={reach.tone} size="compact" body={reach.body} />}
      </div>
      <div className="flex flex-col gap-3">
        <SectionHeader title="What's in it" />
        {view === null && !loadProblem ? (
          <Skeleton variant="row" />
        ) : (
          view && (
            <ul role="list" aria-label="What's in the context folder">
              {view.inside.map((item) => (
                <ListRow
                  key={item.name}
                  role="listitem"
                  metaStyle="plain"
                  leading={<Icon name={INSIDE[item.role].icon} />}
                  title={INSIDE[item.role].what}
                  meta={item.present ? item.name : `${item.name} · not yet`}
                />
              ))}
            </ul>
          )
        )}
        <p className="type-caption text-muted-foreground">
          {current.kind === "workspace" ? "Synapse owns this folder. Warpcore reads it and saves artifacts into it." : "Warpcore reads this folder before each chat here and saves artifacts into it."}
        </p>
      </div>
    </div>
  );
}
