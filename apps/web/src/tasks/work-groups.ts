import { isTaskEnded, type TaskView } from "@warpcore/contracts";

/**
 * The groups work falls in, the same on Home, the Board, and in a project. Kept in one place so the two can't disagree
 * (design check decision 3, Sean, 2027-01-01).
 */
export type WorkGroup = "needs" | "working" | "coming" | "done";

/** In the order they show. */
export const WORK_GROUPS: readonly { group: WorkGroup; title: string }[] = [
  { group: "needs", title: "Needs you" },
  { group: "working", title: "Working" },
  { group: "coming", title: "Coming up" },
  { group: "done", title: "Done" },
];

/**
 * Where a piece of work sits. Anything waiting on the person needs them, and so does work that failed: nothing
 * more happens to it until they look. Queued work is coming up with what's planned: nobody is on it yet. Stopped work
 * is done, since the person stopped it.
 */
export function workGroupOf(task: Pick<TaskView, "state">): WorkGroup {
  if (task.state === "needs_you" || task.state === "failed") return "needs";
  if (task.state === "planned" || task.state === "queued") return "coming";
  if (isTaskEnded(task.state)) return "done";
  return "working";
}

/** A change to look over, which stands after the questions and failures that hold work up. */
export const isReview = (task: Pick<TaskView, "state" | "waiting">) => task.state === "needs_you" && task.waiting?.kind === "proposal";

export type WorkSort = "urgent" | "recent" | "name";

const newest = (a: TaskView, b: TaskView) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || b.id.localeCompare(a.id);
/** Most urgent: what has waited longest first, then the changes to look over, the newest first. */
const urgent = (a: TaskView, b: TaskView) => Number(isReview(a)) - Number(isReview(b)) || (isReview(a) ? newest(a, b) : newest(b, a));

/** The work in its groups, each sorted. `urgent` is Home's order; only Needs you differs from `recent` in it. */
export function groupWork(tasks: readonly TaskView[], sort: WorkSort = "urgent"): Record<WorkGroup, TaskView[]> {
  const out: Record<WorkGroup, TaskView[]> = { needs: [], working: [], coming: [], done: [] };
  for (const task of tasks) out[workGroupOf(task)].push(task);
  for (const { group } of WORK_GROUPS) out[group].sort(sort === "name" ? (a, b) => a.title.localeCompare(b.title) || newest(a, b) : sort === "urgent" && group === "needs" ? urgent : newest);
  return out;
}
