import { useEffect, useState } from "react";
import { AdaptiveDialog, Banner, Button, Checkbox, ListRow, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, Spinner } from "@unicron/ui";
import { ImportResponse, ImportSuggestionsResponse, type ImportPreview, type ImportPreviewProject, type ImportSource, type ImportSuggestion } from "@warpcore/contracts";
import { apiRequest } from "../chat/api";
import { counted, meta } from "../shell/format";
import { useProjectNames } from "../shell/projects";
import { RowGroup } from "../shell/row-group";
import { wordsFor } from "../tasks/task-block";
import { type Choice, firstChoice, type GroupChoice, groupsFor, placeFor, planFor } from "./plan";
import { APP } from "./sources";

const KINDS: { kind: ImportPreviewProject["kind"]; title: string }[] = [
  { kind: "project", title: "Projects" },
  { kind: "repo", title: "With a repo" },
  { kind: "folder", title: "Folders only" },
];

/** What a row says under its name: how much is in it, where it is, and why it isn't ticked when it's not plain. */
const about = (p: ImportPreviewProject) =>
  meta(p.match?.imported ? (p.newChats ? counted(p.newChats, "new chat") : "Up to date") : counted(p.chats, "chat"), p.artifacts ? counted(p.artifacts, "artifact") : null, p.kind === "project" ? null : p.description, p.work.guess === "unclear" && p.kind === "repo" ? p.work.why : null);

/** Where a ticked project goes: the project it matches, a new one, or the Work space. */
function Place({ project, value, onChange }: { project: ImportPreviewProject; value: Exclude<Choice, "skip">; onChange: (next: Choice) => void }) {
  const items: Partial<Record<Choice, string>> = {
    ...(placeFor(project) === "into" ? { into: project.match!.name } : {}),
    ...(project.work.guess !== "work" ? { personal: "New project" } : {}),
    work: "Work space",
  };
  const choices = Object.entries(items) as [Choice, string][];
  // Nothing to choose: said, not asked.
  if (choices.length === 1) return <span className="type-caption text-text-secondary">{choices[0]![1]}</span>;
  return (
    <Select items={items} value={value} onValueChange={(next) => onChange(next as Choice)}>
      <SelectTrigger size="sm" aria-label={`Where ${project.name} goes`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {choices.map(([it, label]) => (
          <SelectItem key={it} value={it}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Which projects to bring in (Settings canvas, 2026-12-22): the person's own repos ticked, anything unclear not, and
 * Select all always in reach. The import then runs on its own, and Past work says how far it is.
 */
export function PickDialog({ source, read, onClose, onStarted }: { source: ImportSource; read: () => Promise<ImportPreview>; onClose: () => void; onStarted: () => void }) {
  const { name } = APP[source];
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [loose, setLoose] = useState(true);
  // Suggest projects (decision 9): asked for on its own, since a local model takes a while. Null while it thinks.
  const [suggestions, setSuggestions] = useState<ImportSuggestion[] | null>([]);
  const [groups, setGroups] = useState<Record<string, GroupChoice>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const names = useProjectNames();
  const idOf = (project: string) => [...names].find(([, n]) => n.toLowerCase() === project.toLowerCase())?.[0] ?? null;

  useEffect(() => {
    let live = true;
    read().then(
      (next) => {
        if (!live) return;
        setPreview(next);
        setChoices(Object.fromEntries(next.projects.map((p) => [p.sourceId, firstChoice(p)])));
        if (!next.loose.newChats) return;
        setSuggestions(null);
        apiRequest(ImportSuggestionsResponse, `/imports/${next.id}/suggest`, {}).then(
          (r) => live && setSuggestions(r.suggestions),
          () => live && setSuggestions([]),
        );
      },
      (err) => live && setProblem(wordsFor(err)),
    );
    return () => void (live = false);
    // One dialog reads once.
  }, []);

  const projects = preview?.projects ?? [];
  const picked = projects.filter((p) => (choices[p.sourceId] ?? "skip") !== "skip");
  const chats = picked.reduce((n, p) => n + p.newChats, 0) + (preview && loose ? preview.loose.newChats : 0);
  const pickAll = (on: boolean) => setChoices(Object.fromEntries(projects.map((p) => [p.sourceId, on ? ((c) => (c && c !== "skip" ? c : placeFor(p)))(choices[p.sourceId]) : "skip"])));

  const start = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await apiRequest(ImportResponse, `/imports/${preview!.id}/run`, { projects: planFor(projects, choices), groups: groupsFor(suggestions ?? [], groups, idOf), loose: loose ? "chats" : "skip" });
      onStarted();
      onClose();
    } catch (err) {
      setProblem(wordsFor(err));
      setBusy(false);
    }
  };

  return (
    <AdaptiveDialog
      open
      size="review"
      height={projects.length > 6 ? "full" : "content"}
      title={`Import from ${name}`}
      description={`Pick what to bring in. ${name} keeps its own copy.`}
      onOpenChange={(open) => !open && !busy && onClose()}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} disabled={!preview || (picked.length === 0 && !(loose && preview.loose.chats > 0))} onClick={() => void start()}>
            {chats ? `Import ${counted(chats, "chat")}` : "Import"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {problem && <Banner tone="critical" size="compact" body={problem} />}
        {!preview && !problem && (
          <div className="flex flex-col gap-3" aria-label={`Reading ${name}`} role="status">
            <Skeleton variant="row" />
            <Skeleton variant="row" />
            <Skeleton variant="row" />
          </div>
        )}
        {projects.length > 1 && (
          <div data-select-all="" className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-surface-popover px-3 py-2">
            <label className="type-label flex items-center gap-3">
              <Checkbox checked={picked.length === projects.length} indeterminate={picked.length > 0 && picked.length < projects.length} onCheckedChange={(next) => pickAll(next === true)} />
              Select all
            </label>
            <span className="type-caption text-text-secondary" aria-live="polite">
              {picked.length} of {counted(projects.length, "project")}
            </span>
          </div>
        )}
        {KINDS.map(({ kind, title }) => {
          const rows = projects.filter((p) => p.kind === kind);
          if (rows.length === 0) return null;
          return (
            <RowGroup key={kind} label={title} title={title}>
              {rows.map((p) => {
                const choice = choices[p.sourceId] ?? "skip";
                return (
                  <ListRow
                    key={p.sourceId}
                    role="listitem"
                    data-project={p.name}
                    metaStyle="plain"
                    title={p.name}
                    meta={about(p)}
                    leading={<Checkbox aria-label={p.name} checked={choice !== "skip"} onCheckedChange={(next) => setChoices((now) => ({ ...now, [p.sourceId]: next === true ? placeFor(p) : "skip" }))} />}
                    action={choice === "skip" ? undefined : <Place project={p} value={choice} onChange={(next) => setChoices((now) => ({ ...now, [p.sourceId]: next }))} />}
                  />
                );
              })}
            </RowGroup>
          );
        })}
        {preview && preview.loose.chats > 0 && (
          <RowGroup label="In no project" title="In no project">
            <ListRow
              role="listitem"
              metaStyle="plain"
              title="Other chats"
              meta={meta(counted(preview.loose.chats, "chat"), "They go to All chats")}
              leading={<Checkbox aria-label="Other chats" checked={loose} onCheckedChange={(next) => setLoose(next === true)} />}
            />
          </RowGroup>
        )}
        {suggestions === null && (
          <p className="type-caption flex items-center gap-2 px-3 text-text-secondary" role="status">
            <Spinner />
            Looking for projects in the other chats
          </p>
        )}
        {suggestions !== null && suggestions.length > 0 && loose && (
          <RowGroup label="Suggested projects" title="Suggested projects">
            {suggestions.map((g) => {
              const into = g.into && idOf(g.into) ? g.into : null;
              return (
                <ListRow
                  key={g.name}
                  role="listitem"
                  metaStyle="plain"
                  title={into ? `Add to ${into}` : g.name}
                  meta={counted(g.chats.length, "chat")}
                  leading={<Checkbox aria-label={into ? `Add to ${into}` : g.name} checked={(groups[g.name] ?? "skip") !== "skip"} onCheckedChange={(next) => setGroups((now) => ({ ...now, [g.name]: next === true ? (into ? "into" : "new") : "skip" }))} />}
                />
              );
            })}
          </RowGroup>
        )}
        {preview && preview.skipped.length > 0 && <Banner tone="warning" size="compact" body={`Couldn't read: ${preview.skipped.slice(0, 3).join(", ")}${preview.skipped.length > 3 ? `, and ${preview.skipped.length - 3} more` : ""}.`} />}
      </div>
    </AdaptiveDialog>
  );
}
