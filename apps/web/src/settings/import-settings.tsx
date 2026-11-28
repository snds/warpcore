import { lazy, Suspense, useState } from "react";
import { FieldRow, FieldRowAction, SectionHeader, Skeleton } from "@unicron/ui";

const ImportsList = lazy(() => import("../imports/imports-list").then((m) => ({ default: m.ImportsList })));
const ImportDialog = lazy(() => import("../imports/import-dialog").then((m) => ({ default: m.ImportDialog })));

/**
 * App Settings › Imports (import canvas, decision 18): every import across projects, with Remove, and a
 * way to start one. Project Settings › Import shows the same list from inside a project.
 */
export function ImportSettings() {
  const [importing, setImporting] = useState(false);
  // Bumped when the dialog closes, so a finished import shows up in the list.
  const [refresh, setRefresh] = useState(0);
  return (
    <div className="flex flex-col gap-8">
      <div>
        <SectionHeader title="Imports" level={3} />
        <Suspense fallback={<Skeleton variant="row" />}>
          <ImportsList refresh={refresh} />
        </Suspense>
      </div>
      <FieldRow
        label="Import"
        description="Brings in Claude projects, chats, and artifacts, or Claude Code and Codex chats from your Mac, or what's new since last time. The source's copy isn't changed."
        action={<FieldRowAction onClick={() => setImporting(true)}>Import</FieldRowAction>}
      >
        {" "}
      </FieldRow>
      {importing && (
        <Suspense fallback={null}>
          <ImportDialog
            onClose={() => {
              setImporting(false);
              setRefresh((n) => n + 1);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
