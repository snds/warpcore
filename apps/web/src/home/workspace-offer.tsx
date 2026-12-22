import { useEffect, useId, useState } from "react";
import { Badge, Banner, Button, Checkbox, ListRow } from "@unicron/ui";
import { WorkspaceProjectsResponse, type WorkspaceProject } from "@warpcore/contracts/this-computer";
import { apiRequest } from "../chat/api";
import { counted, meta } from "../shell/format";
import { projectsChanged } from "../shell/projects";
import { SetupList } from "./setup-list";

/** On the device once the person answered: `later` keeps a row in Get started, `done` asks no more. */
export const OFFER_KEY = "warpcore.workspaceOffer";
/** Rows shown before Show all. */
const FIRST = 3;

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
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [all, setAll] = useState(false);
  const [state, setState] = useState(answered);
  const [adding, setAdding] = useState(false);
  const [failed, setFailed] = useState(false);
  const title = useId();

  useEffect(() => {
    if (state === "done") return;
    let live = true;
    apiRequest(WorkspaceProjectsResponse, "/this-computer/projects").then(
      (r) => live && setFound(r.projects),
      () => live && setFound([]),
    );
    return () => void (live = false);
  }, [state]);

  if (state === "done") return <SetupList />;
  if (!found) return null;
  if (found.length === 0) return <SetupList />;
  if (state === "later") return <SetupList workspace={{ count: found.length, onAdd: () => setState(null) }} />;

  const picked = found.filter((it) => !off.has(it.folder));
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
      <div role="list" aria-label="Projects in your workspace" className="row-group">
        {(all ? found : found.slice(0, FIRST)).map((it) => (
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
                checked={!off.has(it.folder)}
                onCheckedChange={(on) =>
                  setOff((now) => {
                    const next = new Set(now);
                    if (on) next.delete(it.folder);
                    else next.add(it.folder);
                    return next;
                  })
                }
              />
            }
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button loading={adding} disabled={picked.length === 0} onClick={() => void add()}>
          Add {counted(picked.length, "project")}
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
        {!all && found.length > FIRST && (
          <Button variant="ghost" onClick={() => setAll(true)}>
            Show all {found.length}
          </Button>
        )}
      </div>
    </section>
  );
}
