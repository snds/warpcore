import { lazy, Suspense, useId } from "react";
import { FloatButton, Sheet, SheetBody, SheetContent, SheetHeader, SheetHeaderActions, SheetOverline, SheetTitle, Skeleton, useViewport } from "@unicron/ui";
import type { TaskView } from "@warpcore/contracts";
import { taskPath } from "../chat/route";
import { meta } from "../shell/format";
import { navigate } from "../shell/navigation";
import { ORB_COPY } from "./task-status";

const TaskDetail = lazy(() => import("./task-detail").then((m) => ({ default: m.TaskDetail })));

/**
 * A task opened from Home without leaving it (Sean, 2026-11-29: "open that item as a sheet on mobile or pane on
 * desktop"). A side sheet on a desktop, the whole screen on a phone or a short screen, holding the same detail a
 * chat's pane does. Its head says the state and names the task; Open in Tasks goes to its own page.
 */
export function TaskPeek({ task, onOpenChange }: { task: TaskView | null; onOpenChange: (open: boolean) => void }) {
  const { short, widthClass } = useViewport();
  const covers = short || widthClass === "compact";
  const overlineId = useId();
  const titleId = useId();
  return (
    <Sheet open={task !== null} onOpenChange={onOpenChange}>
      {task && (
        <SheetContent side={covers ? "bottom" : "right"} size="md" height={covers ? "full" : undefined} aria-labelledby={`${overlineId} ${titleId}`} data-task-peek={task.id}>
          <SheetHeader>
            <SheetOverline id={overlineId}>{meta("Task", task.stopping ? "Stopping" : ORB_COPY[task.state])}</SheetOverline>
            <SheetTitle id={titleId}>{task.title}</SheetTitle>
          </SheetHeader>
          <SheetHeaderActions>
            <FloatButton size="l" icon="launch" label="Open in Tasks" onClick={() => navigate(taskPath(task.id))} />
          </SheetHeaderActions>
          <SheetBody>
            <Suspense fallback={<Skeleton className="h-(--c-artifact-min-height)" />}>
              <TaskDetail key={task.id} taskId={task.id} layout="beside" />
            </Suspense>
          </SheetBody>
        </SheetContent>
      )}
    </Sheet>
  );
}
