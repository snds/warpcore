import { useEffect } from "react";
import { AppFrameColumn, AppFrameDetail, AppFrameList, useAppFrame } from "@unicron/ui";
import { useAppStatus } from "../chat/conversation-state";
import { TASKS_PATH, taskPath, type Route } from "../chat/route";
import { useOpenCreate } from "../shell/create";
import { goBack, navigate } from "../shell/navigation";
import { ShellNotices } from "../shell/notices";
import { TaskDetail } from "./task-detail";
import { TaskReview } from "./task-review";
import { TasksPlace } from "./tasks-place";

/**
 * The Tasks section: the list of every task, and a task beside it once one is open (`/tasks/<id>`),
 * or that task's changes to review (`/tasks/<id>/review`). From 1024 px the two stand side by side.
 * Narrower, the task is a pushed screen over the list, and Back returns to the list where it was.
 * `/tasks/new` is the list with the New task form over it.
 */
export function TasksSection({ route }: { route: Route }) {
  const { split, phone } = useAppFrame();
  const { status } = useAppStatus();
  const openCreate = useOpenCreate();
  const id = route.kind === "task" || route.kind === "task-review" ? route.id : null;
  const review = route.kind === "task-review";

  // `/tasks/new` opens the form over the list. A form is a layer, not a place, so the address becomes the list's.
  const making = route.kind === "task-new" && status !== "loading";
  useEffect(() => {
    if (!making) return;
    openCreate("task");
    navigate(TASKS_PATH, { replace: true });
  }, [making, openCreate]);

  // A task's way back is the list. Its review's is the task.
  const back = () => goBack(review && id ? taskPath(id) : TASKS_PATH);
  // The notices sit in whichever column is on screen: the list, or a task pushed over it.
  const pushed = id !== null && !split;
  // Pushed at medium width, the way back is the top bar's own button, which the frame draws. Today's task
  // and review still carry a back button of their own, so there it stands down rather than show two.
  const barHasBack = pushed && !phone;
  // Side by side, the review takes the whole content (Desktop 02): its files and its diff are the two columns.
  if (review && id && split) {
    return (
      <AppFrameColumn aria-label="Task">
        <div className="flex h-full min-h-0 min-w-0 flex-col">
          <ShellNotices />
          <TaskReview key={id} taskId={id} layout="page" />
        </div>
      </AppFrameColumn>
    );
  }
  return (
    <>
      <AppFrameList size="fill">
        <div className="flex h-full min-h-0 min-w-0 flex-col">
          {!pushed && <ShellNotices />}
          <div className="flex min-h-0 min-w-0 flex-1">
            <TasksPlace openId={id} />
          </div>
        </div>
      </AppFrameList>
      {id && (
        <AppFrameDetail open size="narrow" onBack={back} aria-label="Task">
          <div className={`flex h-full min-h-0 min-w-0 flex-col ${barHasBack ? "[&_button[aria-label^='Back_to']]:hidden" : ""}`}>
            {pushed && <ShellNotices />}
            {review ? <TaskReview key={id} taskId={id} layout="page" /> : <TaskDetail key={id} taskId={id} layout="page" />}
          </div>
        </AppFrameDetail>
      )}
    </>
  );
}
