import { useEffect, useState } from "react";
import { Banner, Button } from "@unicron/ui";
import type { ContextFound } from "@warpcore/contracts";
import { api } from "../chat/api";
import { projectSettingsPath } from "../chat/route";
import { navigate } from "../shell/navigation";
import { projectsChanged } from "../shell/projects";
import { wordsFor } from "../tasks/task-block";

/**
 * "Use this as the context folder?" (import canvas, Detect; decision 4): a workspace folder that looks like this
 * project's, asked once. Use it, pick another in Project Settings, or keep Warpcore's default. Any answer ends it.
 */
export function ContextAsk({ projectId, confirmed }: { projectId: string; confirmed: boolean }) {
  const [found, setFound] = useState<ContextFound | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (confirmed) return setFound(null);
    let live = true;
    api.projectContext(projectId).then(
      (v) => live && setFound(v.found),
      () => live && setFound(null),
    );
    return () => {
      live = false;
    };
  }, [projectId, confirmed]);
  if (!found) return null;
  const answer = async (change: Parameters<typeof api.updateProject>[1]) => {
    setBusy(true);
    setProblem(null);
    try {
      await api.updateProject(projectId, change);
      setFound(null);
      projectsChanged();
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Banner
      tone="info"
      icon="folder--open"
      title="Use this as the context folder?"
      body={
        <span className="flex flex-col gap-1">
          <span className="type-code-inline">{`workspace / ${found.path}`}</span>
          <span>{problem ?? found.why.join(". ")}</span>
        </span>
      }
      action={
        <span className="flex flex-wrap gap-2">
          <Button size="sm" loading={busy} onClick={() => void answer({ context: { kind: "workspace", path: found.path } })}>
            Use it
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => navigate(projectSettingsPath(projectId, "context"))}>
            Pick another
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void answer({ contextConfirmed: true })}>
            No context folder
          </Button>
        </span>
      }
    />
  );
}
