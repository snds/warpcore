import type { MouseEvent } from "react";
import { openBeside } from "../../shell/navigation";

/**
 * A plain press on a task row's link opens the task beside the chat (`openBeside`, which goes to
 * `/tasks/<id>` until the beside pane exists). A press with a modifier keeps the link's own way: a
 * new tab. Put on the list, so the rows stay the list's own items.
 */
export function openTaskBeside(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
  const id = link?.closest<HTMLElement>("[data-task]")?.dataset.task;
  if (!link || !id) return;
  event.preventDefault();
  openBeside("task", id);
}

