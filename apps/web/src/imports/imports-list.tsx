import { useCallback, useEffect, useState } from "react";
import { Banner, DropdownMenuItem, Icon, ListRow, Skeleton } from "@unicron/ui";
import { ImportsResponse, type ImportView } from "@warpcore/contracts";
import { z } from "zod";
import { apiRequest } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { projectsChanged } from "../shell/projects";
import { useToast, useUndoToast } from "../shell/toasts";
import { When } from "../shell/when";
import { wordsFor } from "../tasks/task-block";

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
/** What an import brought, in a few words. */
export const broughtWords = (v: Pick<ImportView, "counts" | "state">) =>
  v.state === "running"
    ? "Importing"
    : v.state === "failed"
      ? "Stopped"
      : [v.counts.projects && plural(v.counts.projects, "project"), v.counts.chats && plural(v.counts.chats, "chat"), v.counts.artifacts && plural(v.counts.artifacts, "artifact")].filter(Boolean).join(" · ") || "Nothing new";

/**
 * Every import (decisions 13 and 18): what each brought, and Remove, which takes out its chats and the projects it
 * made at once, with Undo. Artifact files stay in the context folder.
 */
export function ImportsList({ refresh = 0 }: { refresh?: number }) {
  const [list, setList] = useState<ImportView[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { refreshSessions } = useConversation();
  const undoToast = useUndoToast();
  const toast = useToast();
  const load = useCallback(() => {
    apiRequest(ImportsResponse, "/imports").then(
      (r) => setList(r.imports.filter((i) => i.state !== "preview" && i.state !== "removed")),
      (err) => setProblem(wordsFor(err)),
    );
  }, []);
  useEffect(load, [load, refresh]);
  const changed = () => {
    load();
    projectsChanged();
    void refreshSessions();
  };
  const remove = async (v: ImportView) => {
    try {
      await apiRequest(z.object({ undoUntil: z.string() }), `/imports/${v.id}/remove`, { files: false });
      changed();
      undoToast({
        what: "Import removed",
        undo: () => void apiRequest(z.unknown(), `/imports/${v.id}/undo-remove`, {}).then(changed, () => toast("It's too late to undo that.")),
      });
    } catch (err) {
      setProblem(wordsFor(err));
    }
  };
  if (problem) return <Banner tone="critical" size="compact" body={problem} />;
  if (list === null) return <Skeleton variant="row" />;
  if (list.length === 0) return <p className="type-body text-text-secondary">Nothing imported yet.</p>;
  return (
    <ul role="list" aria-label="Imports">
      {list.map((v) => (
        <ListRow
          key={v.id}
          role="listitem"
          metaStyle="plain"
          leading={<Icon name="workspace--import" />}
          title="Claude"
          meta={v.failures.length ? `${broughtWords(v)} · ${plural(v.failures.length, "item")} didn't come in` : broughtWords(v)}
          status={<When at={v.finishedAt ?? v.createdAt} />}
          menuLabel="Import actions"
          menu={
            <DropdownMenuItem disabled={v.state === "running"} onClick={() => void remove(v)}>
              <Icon name="trash-can" />
              Remove
            </DropdownMenuItem>
          }
        />
      ))}
    </ul>
  );
}
