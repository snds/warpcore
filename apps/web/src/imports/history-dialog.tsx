import { useEffect, useState } from "react";
import { AdaptiveDialog, Banner, Button, DropdownMenuItem, Icon, ListRow, Skeleton, StatusLabel } from "@unicron/ui";
import { ImportChatsResponse, type ImportSource, type ImportSourceTotals, type ImportView } from "@warpcore/contracts";
import { z } from "zod";
import { apiRequest } from "../chat/api";
import { sessionPath } from "../chat/route";
import { counted } from "../shell/format";
import { RowGroup } from "../shell/row-group";
import { useToast, useUndoToast } from "../shell/toasts";
import { metaLine, When } from "../shell/when";
import { wordsFor } from "../tasks/task-block";
import { APP, broughtWords } from "./sources";

/** The chats an import brought in, each a way into it. */
function Chats({ id }: { id: string }) {
  const [chats, setChats] = useState<ImportChatsResponse["chats"] | null>(null);
  useEffect(() => {
    apiRequest(ImportChatsResponse, `/imports/${id}/chats`).then(
      (r) => setChats(r.chats),
      () => setChats([]),
    );
  }, [id]);
  if (!chats) return <Skeleton variant="row" />;
  if (chats.length === 0) return <p className="type-caption px-3 pb-3 text-text-secondary">None of its chats are here now.</p>;
  return (
    <div role="list" aria-label="Its chats" className="pb-2 pl-4">
      {chats.map((c) => (
        <ListRow key={c.id} role="listitem" size="compact" href={sessionPath(c.id)} title={c.title} />
      ))}
    </div>
  );
}

const month = (iso: string) => {
  const at = new Date(iso);
  return at.toLocaleDateString("en-US", at.getFullYear() === new Date().getFullYear() ? { month: "long" } : { month: "long", year: "numeric" });
};

/** One app's imports, newest first: what each brought, where it went, and what didn't come in and why. */
export function HistoryDialog({ source, runs, totals, onChanged, onChoose, onRetry, onClose }: {
  source: ImportSource;
  runs: ImportView[];
  totals: ImportSourceTotals | undefined;
  onChanged: () => void;
  /** Pick its projects again. Left out when the app can't be read from here. */
  onChoose?: () => void;
  onRetry?: () => void;
  onClose: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const undoToast = useUndoToast();
  const toast = useToast();
  const { name } = APP[source];
  const first = runs.at(-1)?.id;
  const months = [...new Set(runs.map((v) => month(v.createdAt)))];

  const remove = async (v: ImportView) => {
    try {
      await apiRequest(z.object({ undoUntil: z.string() }), `/imports/${v.id}/remove`, { files: false });
      onChanged();
      undoToast({
        what: "Import removed",
        undo: () => void apiRequest(z.unknown(), `/imports/${v.id}/undo-remove`, {}).then(onChanged, () => toast("It's too late to undo that.")),
      });
      if (runs.length === 1) onClose();
    } catch (err) {
      setProblem(wordsFor(err));
    }
  };

  return (
    <AdaptiveDialog
      open
      size="review"
      height={runs.length > 6 ? "full" : "content"}
      title={name}
      description={
        <StatusLabel state={totals?.failed ? "needs-you" : "done"}>{totals?.failed ? `${counted(totals.failed, "chat")} didn't come in` : `${counted(totals?.chats ?? 0, "chat")} in Warpcore`}</StatusLabel>
      }
      onOpenChange={(next) => !next && onClose()}
      footer={
        <>
          {onChoose && (
            <Button variant="secondary" onClick={onChoose}>
              Choose projects
            </Button>
          )}
          <Button onClick={onClose}>Done</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {problem && <Banner tone="critical" size="compact" body={problem} />}
        {months.map((title) => (
          <RowGroup key={title} label={title} title={title}>
            {runs
              .filter((v) => month(v.createdAt) === title)
              .map((v) => (
                <div key={v.id} role="listitem" data-import={v.id}>
                  <ListRow
                    metaStyle="plain"
                    title={broughtWords(v, v.id === first)}
                    meta={metaLine(<When at={v.finishedAt ?? v.createdAt} />, v.into.slice(0, 3).join(", ") + (v.into.length > 3 ? `, and ${v.into.length - 3} more` : ""), v.error)}
                    onClick={v.counts.chats ? () => setOpen(open === v.id ? null : v.id) : undefined}
                    menuLabel="More"
                    menu={
                      <>
                        {v.counts.chats > 0 && (
                          <DropdownMenuItem onClick={() => setOpen(v.id)}>
                            <Icon name="chat" />
                            Show its chats
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem variant="destructive" disabled={v.state === "running"} onClick={() => void remove(v)}>
                          <Icon name="trash-can" />
                          Remove this import
                        </DropdownMenuItem>
                      </>
                    }
                  />
                  {v.failures.length > 0 && (
                    <div className="flex flex-col items-start gap-2 px-3 pb-3">
                      <ul role="list" aria-label="Didn't come in" className="flex flex-col gap-1">
                        {v.failures.map((f) => (
                          <li key={`${f.kind}:${f.sourceId}`} className="type-caption text-text-body">
                            {f.title} · {f.error}
                          </li>
                        ))}
                      </ul>
                      {onRetry && (
                        <Button variant="secondary" size="sm" onClick={onRetry}>
                          Try again
                        </Button>
                      )}
                    </div>
                  )}
                  {open === v.id && <Chats id={v.id} />}
                </div>
              ))}
          </RowGroup>
        ))}
      </div>
    </AdaptiveDialog>
  );
}
