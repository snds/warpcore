import { useEffect, useId, useState } from "react";
import { Badge, Banner, Button, Checkbox, ListRow } from "@unicron/ui";
import { WorkspaceProjectsResponse, type WorkspaceProject } from "@warpcore/contracts/this-computer";
import { apiRequest } from "../chat/api";
import { counted, meta } from "../shell/format";
import { projectsChanged } from "../shell/projects";
import { RowGroup } from "../shell/row-group";
import { SetupList } from "./setup-list";

/** On the device once the person answered: `later` keeps a row in Get started, `done` asks no more. */
export const OFFER_KEY = "warpcore.workspaceOffer";
/** Rows shown before Show all. */
const FIRST = 3;

/** What a project comes with, the ones most likely wanted first (Sean, 2026-12-22). */
const KINDS: { title: string; is: (it: WorkspaceProject) => boolean }[] = [
  { title: "With a repo", is: (it) => it.repo !== null },
  { title: "With notes", is: (it) => it.repo === null && it.notes },
  { title: "Folder only", is: (it) => it.repo === null && !it.notes },
];

const answered = () => {
  try {
    return localStorage.getItem(OFFER_KEY);
  } catch {
    return null;
  }
};
const answer = (value: "later" | "done") => {
  try {
    localStorage.setItem(OFFER_KEY, value);
  } catch {
    // Storage can be refused: it asks again next time.
  }
};

/**
 * Home, the first time, for someone who already has a workspace (setup canvas): its projects, added to the sidebar in
 * one step with their repos and notes. It stands where Get started will, so there's one thing to answer at a time.
 */
export function WorkspaceOffer() {
  const [found, setFound] = useState<WorkspaceProject[] | null>(null);
  /** The ones ticked. Those with a repo start that way: a long workspace has many folders that aren't live projects. */
  const [on, setOn] = useState<ReadonlySet<string>>(new Set());
  const [all, setAll] = useState(false);
  const [state, setState] = useState(answered);
  const [adding, setAdding] = useState(false);
  const [failed, setFailed] = useState(false);
  const title = useId();

  useEffect(() => {
    if (state === "done") return;
    let live = true;
    apiRequest(WorkspaceProjectsResponse, "/this-computer/projects").then(
      (r) => {
        if (!live) return;
        setFound(KINDS.flatMap(({ is }) => r.projects.filter(is)));
        setOn(new Set(r.projects.filter((it) => it.repo).map((it) => it.folder)));
      },
      () => live && setFound([]),
    );
    return () => void (live = false);
  }, [state]);

  if (state === "done") return <SetupList />;
  if (!found) return null;
  if (found.length === 0) return <SetupList />;
  if (state === "later") return <SetupList workspace={{ count: found.length, onAdd: () => setState(null) }} />;

  const picked = found.filter((it) => on.has(it.folder));
  const shown = all ? found : found.slice(0, FIRST);
  const groups = KINDS.map(({ title, is }) => ({ title, rows: shown.filter(is) })).filter(({ rows }) => rows.length > 0);
  const add = async () => {
    setAdding(true);
    setFailed(false);
    try {
      await apiRequest(WorkspaceProjectsResponse, "/this-computer/projects", { folders: picked.map((it) => it.folder) });
      answer("done");
      setState("done");
    } catch {
      setFailed(true);
    } finally {
      // Some may have gone in before it stopped.
      projectsChanged();
      setAdding(false);
    }
  };

  return (
    <section aria-labelledby={title} data-workspace-offer="" className="rule-box flex flex-col gap-4 rounded-lg p-4">
      <div className="flex flex-col gap-1">
        <h2 id={title} className="type-section-title">
          Your workspace has {counted(found.length, "project")}
        </h2>
        <p className="type-caption text-text-secondary">Add them to the sidebar. Each keeps its repo and notes.</p>
      </div>
      {failed && <Banner tone="critical" title="They weren't all added" body="Try again. Nothing is added twice." />}
      <div className="flex items-center justify-between gap-3 px-3">
        <label className="type-label flex items-center gap-3">
          <Checkbox checked={picked.length === found.length} indeterminate={picked.length > 0 && picked.length < found.length} onCheckedChange={(next) => setOn(new Set(next ? found.map((it) => it.folder) : []))} />
          Select all
        </label>
        <span className="type-caption text-text-secondary" aria-live="polite">
          {picked.length} of {found.length} selected
        </span>
      </div>
      {/* Every project scrolls between Select all and Add, so both stay in reach of a long list. */}
      <div data-offer-list="" className={all ? "flex max-h-72 flex-col gap-4 overflow-y-auto short:max-h-48 pointer-fine:fade-y" : "flex flex-col gap-4"}>
        {groups.map(({ title, rows }) => (
          <RowGroup key={title} label={title} title={title}>
            {rows.map((it) => (
              <ListRow
                key={it.folder}
                role="listitem"
                data-folder={it.folder}
                metaStyle="plain"
                title={it.name}
                marks={it.work ? <Badge>Work</Badge> : undefined}
                meta={meta(it.repo && `Repo in ${it.repo.folder}`, it.notes && "Notes found") || "Folder in your workspace"}
                leading={
                  <Checkbox
                    aria-label={it.name}
                    checked={on.has(it.folder)}
                    onCheckedChange={(next) =>
                      setOn((now) => {
                        const kept = new Set(now);
                        if (next) kept.add(it.folder);
                        else kept.delete(it.folder);
                        return kept;
                      })
                    }
                  />
                }
              />
            ))}
          </RowGroup>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button loading={adding} disabled={picked.length === 0} onClick={() => void add()}>
          {picked.length === 0 ? "Add projects" : `Add ${counted(picked.length, "project")}`}
        </Button>
        <Button
          variant="secondary"
          disabled={adding}
          onClick={() => {
            answer("later");
            setState("later");
          }}
        >
          Pick later
        </Button>
        {found.length > FIRST && (
          <Button variant="ghost" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${found.length}`}
          </Button>
        )}
      </div>
    </section>
  );
}
