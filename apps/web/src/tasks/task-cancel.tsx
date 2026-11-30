import { useState } from "react";
import { ConfirmDialog } from "@unicron/ui";
import type { TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { useToast } from "../shell/toasts";
import { wordsFor } from "./task-block";

/**
 * Cancel task: a planned task ends before it runs (Warpcore U-15, U-12). It can't be undone, so it
 * asks first (decisions §10): a question-size `ConfirmDialog`, a sheet on a phone, with focus on
 * Cancel and a yes that repeats the verb. The yes stops the planned task, the one call the server
 * has for it, and a toast names what ended: "Cancelled <title>". A failed yes keeps the question open
 * with the server's words in it.
 *
 * Mount it beside whatever asks (a row's menu or swipe, a plan's buttons) and open it with `task`.
 */
export function CancelTaskAsk({ task, onOpenChange, onCancelled }: { task: TaskView | null; onOpenChange: (open: boolean) => void; onCancelled?: (task: TaskView) => void }) {
  const toast = useToast();
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <ConfirmDialog
      open={task !== null}
      onOpenChange={(open) => {
        if (!open) setProblem(null);
        onOpenChange(open);
      }}
      title="Cancel this task?"
      description="It ends before it runs. This can't be undone."
      confirmLabel="Cancel task"
      tone="destructive"
      error={problem}
      onConfirm={() => {
        if (!task) return;
        setProblem(null);
        return api.taskAction(task.id, "stop").then(
          (ended) => {
            toast(`Cancelled ${task.title}`);
            onCancelled?.(ended);
          },
          (err: unknown) => {
            setProblem(wordsFor(err));
            throw err;
          },
        );
      }}
    />
  );
}

/**
 * Delete task: an ended task (Done, Stopped, Failed) goes for good, its steps and changes with it.
 * The same question-size `ConfirmDialog` as Cancel task, with a yes that repeats the verb, and a
 * toast that names what went: "Deleted <title>". A task still going can't be deleted: Stop it first.
 */
export function DeleteTaskAsk({ task, onOpenChange, onDeleted }: { task: TaskView | null; onOpenChange: (open: boolean) => void; onDeleted?: (task: TaskView) => void }) {
  const toast = useToast();
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <ConfirmDialog
      open={task !== null}
      onOpenChange={(open) => {
        if (!open) setProblem(null);
        onOpenChange(open);
      }}
      title="Delete this task?"
      description="Its steps and changes go with it. This can't be undone."
      confirmLabel="Delete task"
      tone="destructive"
      error={problem}
      onConfirm={() => {
        if (!task) return;
        setProblem(null);
        return api.deleteTask(task.id).then(
          () => {
            toast(`Deleted ${task.title}`);
            onDeleted?.(task);
          },
          (err: unknown) => {
            setProblem(wordsFor(err));
            throw err;
          },
        );
      }}
    />
  );
}
