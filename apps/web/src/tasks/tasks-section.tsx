import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { AppFrameColumn, AppFrameDetail, AppFrameList, EmptyState, useAppFrame } from "@unicron/ui";
import { useAppStatus } from "../chat/conversation-state";
import { TASKS_PATH, taskPath, type Route } from "../chat/route";
import { useOpenCreate } from "../shell/create";
import { goBack, navigate } from "../shell/navigation";
import { ShellNotices } from "../shell/notices";
import { scrollContentToTop, useReselect, useSectionRefresh } from "../shell/refresh";
import { TaskDetail } from "./task-detail";
import { TaskReview } from "./task-review";
import { groupOf, orderTasks, RunningNow, shows, TasksPlace, type Show } from "./tasks-place";
import { useAllTasks } from "./tasks-state";

// A phone's New task is a screen of its own; it loads when first asked for.
const NewTaskScreen = lazy(() => import("./new-task").then((m) => ({ default: m.NewTaskScreen })));

/**
 * The Tasks section: the list of every task, and a task beside it once one is open (`/tasks/<id>`),
 * or that task's changes to review (`/tasks/<id>/review`). From 1024 px the two stand side by side.
 * Narrower, the task is a pushed screen over the list, and Back returns to the list where it was.
 * `/tasks/new` is the list with the New task form over it; on a phone, the form's own full screen (Mobile 09).
 *
 * Side by side, the list's first row is shown beside it on arrival, marked current (decisions §9
 * allows it here: the list puts what waits on the person first). The address stays `/tasks`; that
 * task takes no focus and has no way back, since nothing was opened. An empty Waiting chip puts
 * what runs now beside it (Desktop 06); another empty chip, "Nothing open.".
 */
export function TasksSection({ route }: { route: Route }) {
  const { split, phone } = useAppFrame();
  const { status } = useAppStatus();
  const openCreate = useOpenCreate();
  const id = route.kind === "task" || route.kind === "task-review" ? route.id : null;
  const review = route.kind === "task-review";

  // `/tasks/new` opens the form over the list. A form is a layer, not a place, so the address becomes the list's.
  // A phone's form is a full screen, so there the address is its own.
  const making = route.kind === "task-new" && !phone && status !== "loading";
  const phoneForm = route.kind === "task-new" && phone;
  useEffect(() => {
    if (!making) return;
    openCreate("task");
    navigate(TASKS_PATH, { replace: true });
  }, [making, openCreate]);

  // A task's way back is the list. Its review's is the task.
  const back = () => goBack(review && id ? taskPath(id) : TASKS_PATH);
  const read = useAllTasks();
  const [show, setShow] = useState<Show>("all");
  const refresh = useSectionRefresh(read.load);
  // A second press on the Tasks tab: the list, its top, and every read again (the shell's defaults).
  useReselect("tasks", () => scrollContentToTop());
  const ordered = useMemo(() => (read.tasks ? orderTasks(read.tasks) : null), [read.tasks]);
  const rows = ordered?.filter((task) => shows(show, task)) ?? [];
  const first = split && id === null ? (rows[0]?.id ?? null) : null;
  const selectedId = id ?? first;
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
      <AppFrameList size="fill" onRefresh={refresh.onRefresh}>
        {!pushed && !phoneForm && <ShellNotices />}
        <TasksPlace read={read} show={show} onShow={setShow} selectedId={selectedId} refresh={refresh} />
      </AppFrameList>
      {!id && split && ordered !== null && ordered.length > 0 && (
        <AppFrameDetail open={first !== null} size="narrow" aria-label="Task">
          {first ? (
            <div className="flex h-full min-h-0 min-w-0 flex-col">
              <TaskDetail key={first} taskId={first} layout="page" auto />
            </div>
          ) : show === "waiting" && ordered.some((task) => groupOf(task.state) === "running") ? (
            <RunningNow tasks={ordered.filter((task) => groupOf(task.state) === "running")} />
          ) : (
            <EmptyState overline="Tasks" title="Nothing open." body="Pick a task to see it here." />
          )}
        </AppFrameDetail>
      )}
      {phoneForm && (
        <AppFrameDetail open size="narrow" onBack={() => goBack(TASKS_PATH)} aria-label="New task">
          <Suspense fallback={null}>
            <NewTaskScreen />
          </Suspense>
        </AppFrameDetail>
      )}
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
