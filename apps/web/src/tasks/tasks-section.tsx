import { useEffect, useRef } from "react";
import { AppFrameDetail, AppFrameList, useAppFrame } from "@unicron/ui";
import { useAppStatus } from "../chat/conversation-state";
import { TASKS_PATH, type Route } from "../chat/route";
import { useOpenCreate } from "../shell/create";
import { goBack } from "../shell/navigation";
import { ShellNotices } from "../shell/notices";
import { TaskDetail } from "./task-detail";
import { TasksPlace } from "./tasks-place";

/**
 * `/tasks/<id>/review` is the task with its changes in view: the same detail, scrolled to Changes,
 * with focus there. The task loads after the screen does, so this waits for the section to arrive.
 */
function useChangesInView(box: React.RefObject<HTMLElement | null>, review: boolean, id: string | null) {
  useEffect(() => {
    const el = box.current;
    if (!review || !id || !el) return;
    const show = () => {
      const changes = el.querySelector<HTMLElement>('section[aria-label="Changes"]');
      if (!changes) return false;
      changes.tabIndex = -1;
      changes.scrollIntoView({ block: "start" });
      changes.focus({ preventScroll: true });
      return true;
    };
    if (show()) return;
    const watch = new MutationObserver(() => {
      if (show()) watch.disconnect();
    });
    watch.observe(el, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [box, id, review]);
}

/**
 * The Tasks section: today's list of every task, and today's task detail beside it once one is
 * open (`/tasks/<id>`). From 1024 px the two stand side by side. Narrower, the task is a pushed
 * screen over the list, and Back returns to the list where it was. (The redesign's list, detail and
 * review replace the inside of this.)
 */
export function TasksSection({ route }: { route: Route }) {
  const { split, phone } = useAppFrame();
  const { status } = useAppStatus();
  const openCreate = useOpenCreate();
  const id = route.kind === "task" || route.kind === "task-review" ? route.id : null;
  const detail = useRef<HTMLDivElement>(null);
  useChangesInView(detail, route.kind === "task-review", id);

  // `/tasks/new`: a task is still made inside a chat, so its address hands over to that, in place.
  const making = route.kind === "task-new" && status !== "loading";
  useEffect(() => {
    if (making) openCreate("task", { replace: true });
  }, [making, openCreate]);

  const back = () => goBack(TASKS_PATH);
  // The notices sit in whichever column is on screen: the list, or a task pushed over it.
  const pushed = id !== null && !split;
  // Pushed at medium width, the way back is the top bar's own button, which the frame draws. Today's task
  // detail still carries a back button of its own, so there it stands down rather than show two.
  const barHasBack = pushed && !phone;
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
          <div ref={detail} className={`flex h-full min-h-0 min-w-0 flex-col [&_section:focus]:outline-none ${barHasBack ? "[&_button[aria-label^='Back_to']]:hidden" : ""}`}>
            {pushed && <ShellNotices />}
            <TaskDetail key={id} taskId={id} onBack={back} />
          </div>
        </AppFrameDetail>
      )}
    </>
  );
}
