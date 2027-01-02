import { useMemo, useState } from "react";
import { AppFrameColumn, AppFrameDetail, AppFrameList, EmptyState, useAppFrame } from "@unicron/ui";
import { TASKS_PATH, taskPath, type Route } from "../chat/route";
import { goBack } from "../shell/navigation";
import { PAGE_TOP } from "../layout/measure";
import { ShellNotices } from "../shell/notices";
import { scrollContentToTop, useReselect, useSectionRefresh } from "../shell/refresh";
import { useBoardView } from "./board-view";
import { TaskDetail } from "./task-detail";
import { TaskReview } from "./task-review";
import { ALL_PROJECTS } from "./board-bar";
import { inProject, TasksPlace } from "./tasks-place";
import { groupWork, WORK_GROUPS, type WorkSort } from "./work-groups";
import { useAllTasks } from "./tasks-state";

/**
 * The Board section: the list of every task, and a task beside it once one is open (`/tasks/<id>`),
 * or that task's changes to review (`/tasks/<id>/review`). From 1024 px the two stand side by side.
 * Narrower, the task is a pushed screen over the list, and Back returns to the list where it was.
 *
 * Side by side, the list's first row is shown beside it on arrival, marked current (decisions §9
 * allows it here: the list puts what waits on the person first). The address stays `/tasks`; that
 * task takes no focus and has no way back, since nothing was opened. A project with no tasks puts
 * "Nothing open." beside it.
 */
export function TasksSection({ route }: { route: Route }) {
  const { split, phone } = useAppFrame();
  const id = route.kind === "task" || route.kind === "task-review" ? route.id : null;
  const review = route.kind === "task-review";

  // A task's way back is the list. Its review's is the task.
  const back = () => goBack(review && id ? taskPath(id) : TASKS_PATH);
  const read = useAllTasks();
  const [project, setProject] = useState(ALL_PROJECTS);
  const refresh = useSectionRefresh(read.load);
  // A second press on the Tasks tab: the list, its top, and every read again (the shell's defaults).
  useReselect("tasks", () => scrollContentToTop());
  const [sort, setSort] = useState<WorkSort>("urgent");
  // Columns need a desktop's room, and take all of it: nothing stands beside them.
  const [view, setView] = useBoardView();
  const columns = view === "columns" && split && id === null;
  const top = useMemo(() => {
    const grouped = groupWork((read.tasks ?? []).filter((task) => inProject(project, task)), sort);
    return WORK_GROUPS.flatMap(({ group }) => grouped[group])[0]?.id ?? null;
  }, [read.tasks, project, sort]);
  const first = split && id === null && !columns ? top : null;
  const selectedId = id ?? first;
  // The notices sit in whichever column is on screen: the list, or a task pushed over it.
  const pushed = id !== null && !split;
  // Pushed at medium width, the way back is the top bar's own button, which the frame draws. Today's task
  // and review still carry a back button of their own, so there it stands down rather than show two.
  const barHasBack = pushed && !phone;
  // Side by side, the review takes the whole content (Desktop 02): its files and its diff are the two columns.
  if (review && id && split) {
    return (
      <AppFrameColumn bleed aria-label="Work">
        <div className={`flex h-full min-h-0 min-w-0 flex-col ${PAGE_TOP}`}>
          <ShellNotices />
          <TaskReview key={id} taskId={id} />
        </div>
      </AppFrameColumn>
    );
  }
  return (
    <>
      <AppFrameList size="fill" bleed={columns} onRefresh={refresh.onRefresh}>
        {!pushed && <ShellNotices />}
        <TasksPlace read={read} project={project} onProject={setProject} sort={sort} onSort={setSort} selectedId={selectedId} view={columns ? "columns" : "list"} onView={split && id === null ? setView : undefined} />
      </AppFrameList>
      {!id && split && !columns && (read.tasks?.length ?? 0) > 0 && (
        <AppFrameDetail bleed={first !== null} open={first !== null} size="narrow" aria-label="Work">
          {first ? (
            <div className={`flex h-full min-h-0 min-w-0 flex-col ${PAGE_TOP}`}>
              <TaskDetail key={first} taskId={first} layout="page" auto />
            </div>
          ) : (
            <EmptyState icon="task" title="Nothing open" />
          )}
        </AppFrameDetail>
      )}
      {id && (
        <AppFrameDetail bleed open size="narrow" onBack={back} aria-label="Work">
          <div className={`flex h-full min-h-0 min-w-0 flex-col ${phone ? "" : PAGE_TOP} ${barHasBack ? "ps-4" : ""} ${barHasBack ? "[&_button[aria-label^='Back_to']]:hidden" : ""}`}>
            {pushed && <ShellNotices />}
            {review ? <TaskReview key={id} taskId={id} /> : <TaskDetail key={id} taskId={id} layout="page" />}
          </div>
        </AppFrameDetail>
      )}
    </>
  );
}
