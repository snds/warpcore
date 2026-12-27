import { parseUnifiedDiff, type DiffFile, type DiffFileState } from "@unicron/ui";
import type { FileChange } from "@warpcore/contracts";

/** A file's state, in the words of decisions §11. */
export const CHANGE_WORD: Record<DiffFileState, string> = { added: "Added", modified: "Modified", deleted: "Deleted", renamed: "Renamed" };

/** One changed file, with its lines when the diff has come, and how many it adds and removes. */
export type ChangedFile = { path: string; previousPath?: string; state: DiffFileState; lines: DiffFile["lines"] | null; additions: number | null; deletions: number | null };

/** The files a diff changes, counted from its own lines. Before the diff comes, the proposal's own list, uncounted. */
export function changedFiles(diff: string | null, listed: FileChange[] | null): ChangedFile[] {
  if (diff) {
    return parseUnifiedDiff(diff).map((file) => ({
      path: file.path,
      previousPath: file.previousPath,
      state: file.state,
      lines: file.lines,
      additions: file.lines.filter((line) => line.kind === "added").length,
      deletions: file.lines.filter((line) => line.kind === "removed").length,
    }));
  }
  return (listed ?? []).map((file) => ({ path: file.path, state: file.change, lines: null, additions: null, deletions: null }));
}

/** `+212 −48`, with a true minus sign. */
export const lineCounts = (additions: number, deletions: number) => `+${additions} −${deletions}`;

/**
 * The line under the decision (Desktop 02): what approving does, and that nothing lands any other way.
 * Approving happens only here, by a press: never from a swipe or a notification (apps-contract §4).
 */
export function approveConsequence(applyAs: "push" | "pull_request" | null, baseRef: string): string {
  const what = applyAs === "push" ? `Approving pushes to ${baseRef}.` : applyAs === "pull_request" ? `Approving opens a pull request into ${baseRef}.` : "Approving applies the changes.";
  return `${what} Nothing lands from a swipe or a notification.`;
}

/** What approving does, as the server says (decisions §12): push to the task's base branch, open a pull request, or just Approve. */
export function approveWord(applyAs: "push" | "pull_request" | null, baseRef: string): string {
  if (applyAs === "push") return `Push to ${baseRef}`;
  if (applyAs === "pull_request") return "Open pull request";
  return "Approve";
}

export function savePatch(diff: string, name: string) {
  const url = URL.createObjectURL(new Blob([diff], { type: "text/x-diff" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name.replace(/[^\w.-]+/g, "-").slice(0, 60) || "task"}.patch`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const STATE_LETTER = { added: ["N", "New"], modified: ["E", "Edited"], deleted: ["D", "Deleted"], renamed: ["R", "Renamed"] } as const;

/** A file by its own name, with its folder when another one here has the same name. */
export const shortName = (path: string, files: readonly ChangedFile[]) => {
  const own = path.split("/").at(-1)!;
  return files.some((it) => it.path !== path && it.path.split("/").at(-1) === own) ? path.split("/").slice(-2).join("/") : own;
};
const size = (it: ChangedFile) => (it.additions ?? 0) + (it.deletions ?? 0);
/** Most changed first; what a tool wrote, such as a lockfile, last. */
export const mostFirst = (a: ChangedFile, b: ChangedFile) => Number(isGenerated(a.path)) - Number(isGenerated(b.path)) || size(b) - size(a) || a.path.localeCompare(b.path);
export const isGenerated = (path: string) => /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|composer\.lock|Gemfile\.lock|go\.sum)$|(^|\/)(dist|build|generated|__generated__|__snapshots__)\/|\.(min\.(js|css)|snap|map|tsbuildinfo)$/.test(path);

