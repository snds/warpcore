import { useId, useMemo, useState } from "react";
import { AdaptiveDialog, AdaptiveMenuItem, Banner, Button, ConfirmDialog, EmptyState, ICON_TILE_SWATCHES, Icon, IconTile, ListRow, SearchField, TextField, iconNames, type IconName } from "@unicron/ui";
import { isTaskActive, type Project } from "@warpcore/contracts";
import { useAllTasks } from "../tasks/tasks-state";
import { api } from "../chat/api";
import { OneFieldLayer, useAttempt, wordsFor } from "../chat/list-dialogs";
import { DEFAULT_PROJECT_ICON, defaultSwatch, projectMark, projectsChanged, useInactiveProjects } from "../shell/projects";

/** Glyphs that are a control's own (a chevron, a close, a panel toggle), never a project's mark. */
const CHROME = /^(arrow|arrows|caret|chevron|close|checkmark|overflow-menu|open-panel|side-panel|radio-button|text--align|subtract|add--alt|maximize|minimize|fit-to-screen|redo|undo|unfold)/;
/** The names a project may store (the contract's pattern). */
const STORABLE = /^[a-z0-9]+(?:-{1,2}[a-z0-9]+)*$/;

/** The glyphs a project can wear: Unicron's set, less the ones that are a control's own. */
export function projectIcons(all: readonly string[] = iconNames()): IconName[] {
  return all.filter((name) => STORABLE.test(name) && !CHROME.test(name)) as IconName[];
}

/** A glyph's name in words, to search by: `document--add` reads "document add". */
export const iconWords = (name: string) => name.replace(/-+/g, " ");

/** The glyphs whose words hold every word searched for. */
export function findIcons(icons: readonly IconName[], query: string): IconName[] {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [...icons];
  return icons.filter((name) => words.every((w) => iconWords(name).includes(w)));
}

/** One choice in a picker's grid: a square button that says when it's the one picked (outlined, with the selected fill). */
function Choice({ checked, label, onPick, children }: { checked: boolean; label: string; onPick: () => void; children: React.ReactNode }) {
  return (
    <Button type="button" variant={checked ? "outline" : "ghost"} size="icon-lg" role="radio" aria-checked={checked} aria-label={label} title={label} onClick={onPick}>
      {children}
    </Button>
  );
}

/**
 * Icon and colour (TH.3; TH-start, "The project header and menus"): a project's glyph from
 * Unicron's set, found by search, and its colour, one of twelve or none. A preview shows the pick
 * as the sidebar will. "Reset icon and color" goes back to the defaults. Projects only.
 */
export function ProjectMarkDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const [icon, setIcon] = useState<IconName>((project.icon ?? DEFAULT_PROJECT_ICON) as IconName);
  // 0 is none; the default colour shows as the one picked until the person picks another.
  const [swatch, setSwatch] = useState<number>(project.swatch ?? defaultSwatch(project.id));
  const [query, setQuery] = useState("");
  const { problem, busy, attempt } = useAttempt(onClose);
  const icons = useMemo(() => projectIcons(), []);
  const found = useMemo(() => findIcons(icons, query), [icons, query]);
  const iconsLabel = useId();
  const coloursLabel = useId();
  const changed = icon !== (project.icon ?? DEFAULT_PROJECT_ICON) || swatch !== (project.swatch ?? defaultSwatch(project.id));

  const save = (change: { icon: string | null; swatch: number | null }) =>
    void attempt(async () => {
      await api.updateProject(project.id, change);
      projectsChanged();
    });

  return (
    <AdaptiveDialog
      open
      size="review"
      title="Icon and colour"
      description={project.name}
      onOpenChange={(open) => !open && !busy && onClose()}
      footer={
        <>
          <div className="me-auto">
            <Button type="button" variant="ghost" disabled={busy} onClick={() => save({ icon: null, swatch: null })}>
              Reset icon and color
            </Button>
          </div>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" loading={busy} disabled={!changed} focusableWhenDisabled disabledReason={changed ? undefined : "Pick an icon or a colour first."} onClick={() => save({ icon, swatch })}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <IconTile icon={icon} swatch={swatch || null} size="m" label={`${project.name}'s mark`} />
          <div className="min-w-0 flex-1">
            <SearchField aria-label="Find an icon" placeholder="Find an icon" value={query} onValueChange={setQuery} autoFocus />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <p id={coloursLabel} className="type-label text-text-label">
            Colour
          </p>
          <div role="radiogroup" aria-labelledby={coloursLabel} className="flex flex-wrap gap-1">
            <Choice checked={swatch === 0} label="No colour" onPick={() => setSwatch(0)}>
              <IconTile icon={icon} size="m" />
            </Choice>
            {ICON_TILE_SWATCHES.map((_, i) => (
              <Choice key={i} checked={swatch === i + 1} label={`Colour ${i + 1}`} onPick={() => setSwatch(i + 1)}>
                <IconTile icon={icon} swatch={i + 1} size="m" />
              </Choice>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <p id={iconsLabel} className="type-label text-text-label">
            Icon
          </p>
          {found.length ? (
            <div role="radiogroup" aria-labelledby={iconsLabel} className="flex max-h-64 flex-wrap gap-1 overflow-y-auto">
              {found.map((name) => (
                <Choice key={name} checked={icon === name} label={iconWords(name)} onPick={() => setIcon(name)}>
                  <Icon name={name} />
                </Choice>
              ))}
            </div>
          ) : (
            <p className="type-body text-text-secondary">No icon matches “{query.trim()}”.</p>
          )}
        </div>

        {problem && <Banner tone="critical" size="compact" body={problem} />}
      </div>
    </AdaptiveDialog>
  );
}

/** Rename (TH.3): the name filled in, Save off while it's empty or the same. */
export function RenameProjectDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const [name, setName] = useState(project.name);
  const { problem, busy, attempt } = useAttempt(onClose);
  const trimmed = name.trim();
  return (
    <OneFieldLayer
      title="Rename project"
      changed={name !== project.name}
      busy={busy}
      problem={problem}
      saveOff={!trimmed || trimmed === project.name}
      saveReason={trimmed ? "Change the name first." : "A name is needed."}
      onSave={() =>
        void attempt(async () => {
          await api.updateProject(project.id, { name: trimmed });
          projectsChanged();
        })
      }
      onClose={onClose}
    >
      <TextField label="Name" autoFocus onFocus={(e) => e.currentTarget.select()} maxLength={120} disabled={busy} value={name} onChange={(e) => setName(e.target.value)} />
    </OneFieldLayer>
  );
}

/**
 * Delete (TH.3, Sean 2026-11-26): for good, so it asks for the project's name before Delete turns on.
 * Its chats, tasks, docs and automations go with it. Make inactive is the safe choice, and says so.
 */
export function DeleteProjectQuestion({ project, onClose, onDeleted }: { project: Project; onClose: () => void; onDeleted: () => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const armed = typed.trim() === project.name;
  // A running task holds a sandbox, so the server won't delete under it (audit G18): name them, and stop them here.
  const { tasks, load, put } = useAllTasks();
  const running = (tasks ?? []).filter((t) => t.projectId === project.id && (isTaskActive(t.state) || t.stopping));
  const [stopping, setStopping] = useState(false);
  const stopAll = async () => {
    setStopping(true);
    setProblem(null);
    try {
      for (const t of running.filter((t) => !t.stopping)) put(await api.taskAction(t.id, "stop"));
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setStopping(false);
      void load();
    }
  };
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Delete ${project.name}?`}
      description="Its chats, tasks, docs and automations will be gone for good. Make inactive keeps them instead."
      confirmLabel="Delete"
      confirmIcon="trash-can"
      tone="destructive"
      confirmDisabled={!armed || running.length > 0}
      disabledReason={running.length > 0 ? "Stop its running tasks first." : armed ? undefined : "Type the project's name to turn this on."}
      error={problem}
      onConfirm={async () => {
        setProblem(null);
        try {
          await api.deleteProject(project.id);
        } catch (err) {
          setProblem(wordsFor(err));
          throw err;
        }
        projectsChanged();
        onDeleted();
      }}
    >
      {running.length > 0 && (
        <Banner
          tone="warning"
          size="compact"
          data-delete-running=""
          body={running.length === 1 ? `${running[0]!.title} is still running.` : `${running.length} tasks are still running.`}
          action={
            <Button size="sm" variant="secondary" loading={stopping || running.every((t) => t.stopping)} onClick={() => void stopAll()}>
              {running.length === 1 ? "Stop it" : "Stop all"}
            </Button>
          }
        />
      )}
      <TextField label={`Type ${project.name} to confirm`} autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
    </ConfirmDialog>
  );
}

/**
 * Inactive projects (TH.3): each with its mark, Make active, and Delete. Making one active brings its
 * chats back, the ones it archived. Delete asks for the name, as from the sidebar.
 */
export function InactiveProjectsDialog({ onClose, onReactivated }: { onClose: () => void; onReactivated: () => void }) {
  const projects = useInactiveProjects();
  const [deleting, setDeleting] = useState<Project | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const reactivate = async (project: Project) => {
    setBusy(project.id);
    setProblem(null);
    try {
      await api.updateProject(project.id, { archived: false });
      projectsChanged();
      onReactivated();
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <AdaptiveDialog open size="review" title="Inactive projects" onOpenChange={(open) => !open && onClose()} footer={<Button type="button" variant="secondary" onClick={onClose}>Done</Button>}>
        <div className="flex flex-col gap-3">
          {projects.length ? (
            <div role="list" aria-label="Inactive projects">
              {projects.map((p) => {
                const mark = projectMark(p);
                return (
                  <ListRow
                    key={p.id}
                    role="listitem"
                    leading={<IconTile icon={mark.icon} swatch={mark.swatch} size="s" />}
                    title={p.name}
                    action={
                      <Button type="button" size="sm" variant="secondary" loading={busy === p.id} onClick={() => void reactivate(p)}>
                        Make active
                      </Button>
                    }
                    menu={
                      <AdaptiveMenuItem icon="trash-can" onSelect={() => setDeleting(p)}>
                        Delete
                      </AdaptiveMenuItem>
                    }
                    menuLabel={`More actions for ${p.name}`}
                  />
                );
              })}
            </div>
          ) : (
            <EmptyState icon="archive" title="No inactive projects" body="A project you make inactive waits here, with its chats." />
          )}
          {problem && <Banner tone="critical" size="compact" body={problem} />}
        </div>
      </AdaptiveDialog>
      {deleting && <DeleteProjectQuestion project={deleting} onClose={() => setDeleting(null)} onDeleted={() => setDeleting(null)} />}
    </>
  );
}
