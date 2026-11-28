import { useEffect, useId, useRef, useState } from "react";
import { AdaptiveDialog, Banner, Button, FilterChip, FilterChipGroup, Icon, Progress, Spinner } from "@unicron/ui";
import { ImportPreview, ImportResponse, ImportSuggestionsResponse, type ImportPick, type ImportPlan, type ImportPreviewProject, type ImportSuggestion, type ImportView } from "@warpcore/contracts";
import { ApiFailure, apiRequest } from "../chat/api";
import { projectsChanged, useProjectNames } from "../shell/projects";
import { wordsFor } from "../tasks/task-block";

/** Where each Claude project goes: a new personal project, the Work space, one already here, or nowhere. */
type Choice = "skip" | "personal" | "work" | "into";

/**
 * The first pick for a project (decision 3): work goes to the Work space, personal to a project, and an unclear
 * one starts on Skip, so nothing from work joins personal projects unless the person says so. One imported before
 * goes back where it went.
 */
export function firstChoice(p: Pick<ImportPreviewProject, "work" | "match">): Choice {
  if (p.match?.imported) return "into";
  if (p.work.guess === "work") return "work";
  if (p.work.guess === "personal") return p.match && p.match.partition === "personal" ? "into" : "personal";
  return "skip";
}

/** The plan a set of choices makes. An "into" whose project is work stays work, and the other way round. */
export function planFor(projects: readonly ImportPreviewProject[], choices: Record<string, Choice>): ImportPick[] {
  return projects.map((p) => {
    const choice = choices[p.sourceId] ?? "skip";
    if (choice === "skip") return { sourceId: p.sourceId, to: "skip", partition: "personal" };
    if (choice === "into" && p.match) return { sourceId: p.sourceId, to: { projectId: p.match.projectId }, partition: p.match.partition };
    return { sourceId: p.sourceId, to: "new", partition: choice === "work" ? "work" : "personal" };
  });
}

/** Where a suggested group goes: nowhere until approved, a new project, or the project it named. */
type GroupChoice = "skip" | "new" | "into";

/** The approved suggestions as the plan's groups. `into` needs the project's id, from its name. */
export function groupsFor(suggestions: readonly ImportSuggestion[], choices: Record<string, GroupChoice>, idOf: (name: string) => string | null): NonNullable<ImportPlan["groups"]> {
  return suggestions.flatMap((g): NonNullable<ImportPlan["groups"]> => {
    const choice = choices[g.name] ?? "skip";
    const id = g.into ? idOf(g.into) : null;
    if (choice === "skip") return [];
    if (choice === "into" && id) return [{ name: g.name, chats: g.chats, to: { projectId: id } }];
    return [{ name: g.name, chats: g.chats, to: "new" as const }];
  });
}

/** Past this, the export goes in pieces: Cloudflare's free plan refuses one request over 100 MB. */
export const ONE_REQUEST_BYTES = 90 * 1024 * 1024;
const TRIES = 4;

async function answer<T>(res: Response, parse: (body: unknown) => T): Promise<T> {
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (!res.ok) throw new ApiFailure(res.status, body?.error?.message ?? "That didn't go through. Try again.");
  return parse(body);
}

/**
 * The export's bytes. A small one is the request's body; a big one goes in pieces, each sent again if the
 * connection drops, carrying on from what the server says it has. Neither is read into the page first.
 */
export async function upload(file: File, onProgress: (fraction: number) => void = () => {}): Promise<ImportPreview> {
  if (file.size <= ONE_REQUEST_BYTES) {
    const res = await fetch("/api/imports/claude", { method: "POST", headers: { "content-type": "application/zip" }, body: file });
    return answer(res, (b) => ImportPreview.parse(b));
  }
  const json = { "content-type": "application/json" };
  const started = await answer(await fetch("/api/imports/claude/uploads", { method: "POST", headers: json, body: JSON.stringify({ size: file.size }) }), (b) => b as { upload: string; chunkBytes: number; received: number });
  const at = `/api/imports/claude/uploads/${started.upload}`;
  let received = started.received;
  let failures = 0;
  while (received < file.size) {
    onProgress(received / file.size);
    try {
      const res = await fetch(`${at}?offset=${received}`, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: file.slice(received, received + started.chunkBytes) });
      const body = (await res.json().catch(() => null)) as { received?: number } | null;
      if (res.status === 409 && typeof body?.received === "number") received = body.received;
      else if (res.ok && typeof body?.received === "number") {
        received = body.received;
        failures = 0;
      } else throw new ApiFailure(res.status, "That didn't go through. Try again.");
    } catch (err) {
      if (++failures >= TRIES) throw err;
      // Ask what arrived, then carry on from there.
      const status = await fetch(at).then((r) => (r.ok ? (r.json() as Promise<{ received: number }>) : null), () => null);
      if (status) received = status.received;
    }
  }
  onProgress(1);
  return answer(await fetch(`${at}/done`, { method: "POST", headers: json, body: "{}" }), (b) => ImportPreview.parse(b));
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const counts = (p: { chats: number; artifacts: number; files?: number }) =>
  [p.chats && plural(p.chats, "chat"), p.artifacts && plural(p.artifacts, "artifact"), p.files && plural(p.files, "file")].filter(Boolean).join(" · ") || "Nothing in it yet";

/**
 * Import (import canvas, Start, Preview, Running): add the claude.ai export, or read the agent apps on the Mac, pick where each project
 * goes, then it runs on the server, so the dialog can close. Artifacts land in each project's context folder at their
 * latest version; chats come in resumable; chats in no project land in Chats. Claude's copy is never changed.
 */
export function ImportDialog({ onClose }: { onClose: () => void }) {
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  // Suggest projects (decision 9): asked once the preview is in, on the local model; null while it thinks.
  const [suggestions, setSuggestions] = useState<ImportSuggestion[] | null>(null);
  const [groupChoices, setGroupChoices] = useState<Record<string, GroupChoice>>({});
  const names = useProjectNames();
  const idOf = (name: string) => [...names].find(([, n]) => n.toLowerCase() === name.toLowerCase())?.[0] ?? null;
  const [run, setRun] = useState<ImportView | null>(null);
  const [busy, setBusy] = useState(false);
  // How much of a big export has gone up, 0 to 1; null for a small one, which goes in one request.
  const [sent, setSent] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const listLabel = useId();

  // While it runs, look again every two seconds; it carries on on the server if the dialog closes.
  useEffect(() => {
    if (!run || run.state !== "running") return;
    const timer = setInterval(() => {
      apiRequest(ImportResponse, `/imports/${run.id}`).then(
        (r) => {
          setRun(r.import);
          if (r.import.state !== "running") projectsChanged();
        },
        () => {},
      );
    }, 2000);
    return () => clearInterval(timer);
  }, [run]);

  /** A source read: its preview, with Suggest projects asked for when it has loose chats. */
  const read = async (get: () => Promise<ImportPreview>) => {
    setBusy(true);
    setProblem(null);
    try {
      const next = await get();
      setPreview(next);
      setChoices(Object.fromEntries(next.projects.map((p) => [p.sourceId, firstChoice(p)])));
      if (next.loose.chats > 0) {
        setSuggestions(null);
        apiRequest(ImportSuggestionsResponse, `/imports/${next.id}/suggest`, {}).then(
          (r) => setSuggestions(r.suggestions),
          () => setSuggestions([]),
        );
      } else setSuggestions([]);
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
      setSent(null);
      if (picker.current) picker.current.value = "";
    }
  };
  const pick = (file: File | undefined) => (file ? read(() => upload(file, file.size > ONE_REQUEST_BYTES ? setSent : undefined)) : Promise.resolve());
  // Agent apps on the Mac (Claude Code, Codex), read through Synapse there; only personal repositories' chats come.
  const readAgents = () => read(() => apiRequest(ImportPreview, "/imports/agents", {}));

  const start = async () => {
    if (!preview) return;
    setBusy(true);
    setProblem(null);
    try {
      const r = await apiRequest(ImportResponse, `/imports/${preview.id}/run`, { projects: planFor(preview.projects, choices), groups: groupsFor(suggestions ?? [], groupChoices, idOf), loose: "chats" });
      setRun(r.import);
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };

  const going = preview ? preview.projects.filter((p) => (choices[p.sourceId] ?? "skip") !== "skip").length : 0;
  const footer = run ? (
    <Button type="button" variant={run.state === "running" ? "secondary" : "default"} onClick={onClose}>
      {run.state === "running" ? "Keep going in the background" : "Done"}
    </Button>
  ) : preview ? (
    <>
      <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
        Cancel
      </Button>
      <Button type="button" loading={busy} disabled={going === 0 && preview.loose.chats === 0} onClick={() => void start()}>
        Import
      </Button>
    </>
  ) : (
    <Button type="button" variant="ghost" onClick={onClose}>
      Cancel
    </Button>
  );

  return (
    <AdaptiveDialog open size="review" title="Import" description="A snapshot you can refresh later. The source's copy isn't changed." onOpenChange={(open) => !open && !busy && onClose()} footer={footer}>
      <div className="flex flex-col gap-4">
        {problem && <Banner tone="critical" size="compact" body={problem} />}
        {!preview && !run && (
          <div className="flex flex-col items-start gap-3">
            <p className="type-body text-text-secondary">Add your claude.ai export. Get it in Claude: Settings, Privacy, Export data.</p>
            <input ref={picker} type="file" accept=".zip,application/zip" className="sr-only" aria-label="Claude export" onChange={(e) => void pick(e.target.files?.[0])} />
            <Button type="button" loading={busy} onClick={() => picker.current?.click()}>
              <Icon name="ZIP" />
              Add the export
            </Button>
            <p className="type-body text-text-secondary">Or read Claude Code and Codex on your Mac, through Synapse. Only chats in your own repositories come.</p>
            <Button type="button" variant="secondary" loading={busy} onClick={() => void readAgents()}>
              <Icon name="laptop" />
              Read agent apps
            </Button>
            {sent !== null && (
              <div className="w-full">
                <Progress value={Math.round(sent * 100)} aria-label={`Uploading, ${Math.round(sent * 100)}%`} />
              </div>
            )}
          </div>
        )}
        {preview && !run && (
          <>
            <p id={listLabel} className="type-body text-text-secondary">
              Pick where each project goes. Work projects only go to the Work space.
            </p>
            <ul role="list" aria-labelledby={listLabel} className="flex flex-col">
              {preview.projects.map((p) => {
                const choice = choices[p.sourceId] ?? "skip";
                return (
                  <li key={p.sourceId} className="flex flex-col gap-2 py-3">
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 text-text-secondary">
                        <Icon name={p.work.guess === "work" ? "portfolio" : "folder"} />
                      </span>
                      <div className="flex min-w-0 flex-col">
                        <span className="type-ui text-text-body">{p.name}</span>
                        <span className="type-caption text-text-secondary">{p.match?.imported ? `${counts({ ...p, chats: p.newChats })} new` : counts(p)}</span>
                        {p.work.guess !== "personal" && <span className="type-caption text-text-secondary">{p.work.why}</span>}
                      </div>
                    </div>
                    <FilterChipGroup label={`Where ${p.name} goes`} value={choice} onValueChange={(v) => setChoices((c) => ({ ...c, [p.sourceId]: v as Choice }))}>
                      <FilterChip value="skip">Skip</FilterChip>
                      {p.match && (p.work.guess !== "work" || p.match.partition === "work") && <FilterChip value="into">{`Add to ${p.match.name}`}</FilterChip>}
                      {p.work.guess !== "work" && <FilterChip value="personal">New project</FilterChip>}
                      <FilterChip value="work">Work space</FilterChip>
                    </FilterChipGroup>
                  </li>
                );
              })}
            </ul>
            {preview.loose.chats > 0 && suggestions === null && (
              <p className="flex items-center gap-2 type-caption text-text-secondary">
                <Spinner />
                Suggesting projects for chats in no project, on the local model
              </p>
            )}
            {suggestions && suggestions.length > 0 && (
              <ul role="list" aria-label="Suggested projects" className="flex flex-col">
                {suggestions.map((g) => {
                  const into = g.into && idOf(g.into) ? g.into : null;
                  return (
                    <li key={g.name} className="flex flex-col gap-2 py-3">
                      <div className="flex min-w-0 flex-col">
                        <span className="type-ui text-text-body">{into ? `Add to ${into}` : g.name}</span>
                        <span className="type-caption text-text-secondary">{`Suggested · ${plural(g.chats.length, "chat")}`}</span>
                      </div>
                      <FilterChipGroup label={`Where ${g.name} goes`} value={groupChoices[g.name] ?? "skip"} onValueChange={(v) => setGroupChoices((c) => ({ ...c, [g.name]: v as GroupChoice }))}>
                        <FilterChip value="skip">Skip</FilterChip>
                        {into && <FilterChip value="into">{`Add to ${into}`}</FilterChip>}
                        <FilterChip value="new">New project</FilterChip>
                      </FilterChipGroup>
                    </li>
                  );
                })}
              </ul>
            )}
            {preview.loose.chats > 0 && (
              <p className="type-caption text-text-secondary">{`Chats in no project, or skipped above, land in Chats.`}</p>
            )}
            {preview.skipped.length > 0 && <Banner tone="warning" size="compact" body={`Couldn't read: ${preview.skipped.join(", ")}.`} />}
          </>
        )}
        {run && (
          <div className="flex flex-col gap-3" aria-live="polite">
            <div className="flex items-center gap-2">
              {run.state === "running" ? <Spinner /> : <Icon name={run.state === "done" ? "checkmark--outline" : "error"} />}
              <span className="type-body">
                {run.state === "running" ? "Importing from Claude" : run.state === "done" ? "Imported" : (run.error ?? "The import stopped.")}
              </span>
            </div>
            {run.state !== "running" && (
              <p className="type-body text-text-secondary">
                {[run.counts.projects && plural(run.counts.projects, "project"), run.counts.chats && plural(run.counts.chats, "chat"), run.counts.artifacts && plural(run.counts.artifacts, "artifact"), run.counts.files && plural(run.counts.files, "file")].filter(Boolean).join(" · ") || "Nothing new."}
              </p>
            )}
            {run.failures.length > 0 && <Banner tone="warning" size="compact" body={`${plural(run.failures.length, "item")} didn't come in. The rest did.`} />}
            {run.state === "running" && <p className="type-caption text-text-secondary">This keeps going if you close it.</p>}
          </div>
        )}
      </div>
    </AdaptiveDialog>
  );
}
