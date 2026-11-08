import { RULE_BY_CODE } from "./rules";
import { type Finding, type SessionTrace, severityRank, type TaskFacts } from "./types";

/**
 * M3. "A pause does four things: the runner stops at the next step boundary, a banner appears in every
 * open surface session, Home Assistant pushes to your phone, and a notification offers a one-click
 * triage session." This decides the first: which task, and when. The monitor can read and pause; it
 * can't edit, merge or override anything, so stopping is the only move it makes on a task.
 */
export type PauseAction =
  /** Stop the run now: a boundary rule, or a run already between steps. */
  | "stop_now"
  /** Stop once the open step ends. */
  | "stop_at_step"
  /** Already waiting on a person: hold it there, so a question can't time out into going on. */
  | "hold_waiting";

export type PauseDecision = { taskId: string; action: PauseAction; finding: Finding };

const ACTIVE: TaskFacts["state"][] = ["queued", "running"];

/** The pause each task in a session needs, if any. A finding with no task pauses every active task in its session. */
export function decidePauses(trace: Pick<SessionTrace, "tasks">, findings: Finding[]): PauseDecision[] {
  const urgent = findings.filter((f) => f.severity === "urgent" && RULE_BY_CODE.get(f.code)?.pause);
  const decisions: PauseDecision[] = [];
  for (const task of trace.tasks) {
    const mine = urgent.filter((f) => f.taskId === task.id || f.taskId === null).sort((a, b) => severityRank(a.severity) - severityRank(b.severity) || (RULE_BY_CODE.get(a.code)!.pause === "now" ? -1 : 1));
    const finding = mine[0];
    if (!finding) continue;
    if (task.state === "needs_you") decisions.push({ taskId: task.id, action: "hold_waiting", finding });
    else if (ACTIVE.includes(task.state)) {
      const now = RULE_BY_CODE.get(finding.code)!.pause === "now" || task.state === "queued" || task.openStep === null;
      decisions.push({ taskId: task.id, action: now ? "stop_now" : "stop_at_step", finding });
    }
  }
  return decisions;
}
