import type { TaskView, WorkState } from "@warpcore/contracts";

/**
 * T3: Linear, as the mirror needs it. Warpcore never holds the app token (TX16): every call goes through
 * `linear-sy` (Synapse's Linear route), which holds it in sy-access and turns each of these named calls into
 * one fixed GraphQL request. The calls name what they do, so Synapse allows these and nothing wider.
 * The contract is docs/linear/mirror.md; tests use `fakeLinear`.
 */
export type LinearPort = {
  /** Finds the task's issue by its marker, or files one in team SEA. Idempotent, so a retry never files twice. */
  ensureIssue(input: { marker: string; title: string; description: string; status: AgentStatus }): Promise<{ issueId: string; url: string | null }>;
  /** Opens the app's agent session on the issue, so activities show as the app. */
  openSession(input: { issueId: string; links: { label: string; url: string }[] }): Promise<{ agentSessionId: string }>;
  activity(input: { agentSessionId: string; kind: ActivityKind; body: string; ephemeral: boolean }): Promise<void>;
  plan(input: { agentSessionId: string; steps: PlanStep[] }): Promise<void>;
  status(input: { issueId: string; status: AgentStatus }): Promise<void>;
  /** Audit G1: whether the app is signed in and when that runs out, read from Synapse's own record. Optional: an older Synapse lacks it. */
  signin?(): Promise<{ signedIn: boolean; expiresAt: string | null }>;
};

/** Team SEA's Agent statuses (T3.4). Synapse maps each to its workflow state by name. */
export const AgentStatus = ["todo", "working", "needs_input", "review", "done"] as const;
export type AgentStatus = (typeof AgentStatus)[number];

/** Linear's agent activity types. */
export type ActivityKind = "thought" | "action" | "elicitation" | "response" | "error";
export type PlanStep = { content: string; status: "pending" | "inProgress" | "completed" | "canceled" };

/**
 * Each Warpcore state maps to exactly one Agent status (TX14). Paused still reads as Working, because
 * Linear has no paused status and the task resumes on its own. Quiet (finished, not yet marked done) is Review.
 */
export const STATUS_OF: Record<WorkState, AgentStatus> = {
  draft: "todo",
  queued: "todo",
  working: "working",
  waiting: "working",
  waiting_on_you: "needs_input",
  failed: "needs_input",
  ready_to_check: "review",
  finishing: "review",
  quiet: "review",
  done: "done",
};

const ACTIVITY_OF: Record<WorkState, ActivityKind> = {
  draft: "thought",
  queued: "thought",
  working: "thought",
  waiting: "thought",
  waiting_on_you: "elicitation",
  failed: "error",
  ready_to_check: "response",
  finishing: "thought",
  quiet: "response",
  done: "response",
};

type MirrorFacts = Pick<TaskView, "id" | "title" | "plan" | "stepsDone" | "progress" | "state"> & { work: NonNullable<TaskView["work"]> };

/** What Linear should show for a task now. Ids, the title, the plan and the recap line only: no instructions, no transcript text. */
export function desiredOf(task: MirrorFacts, clean: (text: string) => string = (t) => t) {
  const { state, recap } = task.work;
  const ended = state === "done" || state === "quiet" || state === "ready_to_check" || state === "finishing";
  const stopped = task.state === "failed" || task.state === "stopped";
  const open = task.progress ? task.progress.step - 1 : -1;
  const steps: PlanStep[] = task.plan.map((content, i) => ({
    content: clean(content),
    status: ended && !stopped ? "completed" : i < task.stepsDone ? "completed" : i === open ? "inProgress" : stopped ? "canceled" : "pending",
  }));
  const body = [recap.happened, recap.needsYou].filter(Boolean).map((line) => clean(line!)).join("\n\n") || clean(recap.headline);
  return {
    status: STATUS_OF[state],
    steps,
    planKey: JSON.stringify(steps),
    activity: { kind: ACTIVITY_OF[state], body, ephemeral: state === "working" || state === "queued" },
    recapKey: `${state}|${body}`,
    title: clean(task.title),
  };
}
