import { useCallback, useEffect, useState } from "react";
import { AppFrameInset, DiffBlock, EmptyState, Skeleton } from "@unicron/ui";
import { DOC_CHANGES, type DocChange } from "@warpcore/contracts";
import { api } from "../chat/api";
import { clockTime } from "../shell/format";
import { lineDiff } from "./line-diff";

type Record = { state: "looking" } | { state: "failed" } | { state: "read"; changes: DocChange[] };

/** A sitting's time as its header says it: `Dec 9, 1:40 PM`. */
export function sittingTime(at: string): string {
  const when = new Date(at);
  return `${when.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${clockTime(when)}`;
}

/**
 * A doc's Changes tab (SCR-doc, "See what changed"; panel decision "What changed since I last looked?"):
 * one block per sitting, newest first and open, each showing what that sitting added and removed. The
 * oldest one is compared with nothing only when the record starts there; otherwise it's the baseline and
 * isn't drawn. Read each time the tab opens, so a sitting just saved shows.
 */
export default function DocChanges({ docId }: { docId: string }) {
  const [record, setRecord] = useState<Record>({ state: "looking" });
  const read = useCallback(() => {
    let current = true;
    setRecord({ state: "looking" });
    api.docChanges(docId).then(
      (changes) => current && setRecord({ state: "read", changes }),
      () => current && setRecord({ state: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [docId]);
  useEffect(() => read(), [read]);

  if (record.state === "looking")
    return (
      <AppFrameInset>
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading changes">
          <Skeleton variant="row" />
          <Skeleton variant="row" />
        </div>
      </AppFrameInset>
    );
  if (record.state === "failed")
    return <EmptyState size="sm" tone="critical" title="Changes couldn't be loaded" body="Check your connection and try again." actionLabel="Try again" onAction={read} />;

  const { changes } = record;
  // Where the record starts, the oldest sitting is shown against an empty doc. Past DOC_CHANGES it's only the baseline.
  const shown = changes.length < DOC_CHANGES ? changes : changes.slice(0, -1);
  const blocks = shown
    .map((change, at) => ({ change, lines: lineDiff(changes[at + 1]?.text ?? "", change.text) }))
    .filter((block) => block.lines.length > 0);
  if (blocks.length === 0) return <EmptyState size="sm" data-part="no-changes" title="No changes yet" body="Edits show here once they're saved." />;

  return (
    <AppFrameInset>
      <div data-part="changes" className="flex flex-col gap-3 pb-6">
        {blocks.map(({ change, lines }, at) => (
          <DiffBlock
            key={change.savedAt}
            path={sittingTime(change.savedAt)}
            lines={lines}
            foldable
            defaultOpen={at === 0}
            defaultWrap
            aria-label={`Changes saved ${sittingTime(change.savedAt)}`}
          />
        ))}
      </div>
    </AppFrameInset>
  );
}
