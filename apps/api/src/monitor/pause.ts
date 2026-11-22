import { and, eq, inArray } from "drizzle-orm";
import { QUESTION_WAIT_MS } from "@warpcore/contracts";
import { decidePauses, deepLinks, type Finding, type LedgerIssue, type PauseAction, type SessionTrace, triagePrompt } from "@warpcore/monitor";
import type { Db } from "../db/client";
import type { StoredMonitorHold } from "../db/schema";
import { TaskConflict, type TaskRunner } from "../tasks/runner";
import type { TaskStore } from "../tasks/store";
import type { Ledger } from "./ledger";
import { issueUrl } from "./attention";
import { monitorHolds } from "./schema";

export type PauserOptions = {
  db: Db;
  tasks: TaskStore;
  ledger: Ledger;
  /** M4: the work store's ledger, for pauses on work tasks. */
  workLedger?: Ledger | null;
  runner: Pick<TaskRunner, "stop">;
  /** Where the app is, for the triage prompt's fetch link. */
  appUrl: string;
  /** How often a pause waiting on a step boundary or a run's end looks again. */
  tickMs?: number;
  now?: () => number;
};

const NOTE = (issue: LedgerIssue) => `Paused by the session monitor: ${issue.code} ${issue.title} (${issue.id}).`;

/**
 * M3's pause injection, through the task API's own paths only. A running task gets the stop path: at
 * the next step boundary (or now, for a boundary rule) the runner is asked to stop, and once its run has
 * ended the task waits on Sean with the monitor's hold. A task already waiting on a question or changes
 * keeps them under the hold, out of the question's timeout, until Go on puts them back. The monitor
 * never answers, applies or edits anything.
 */
export function createPauser(options: PauserOptions) {
  const { db, tasks } = options;
  const now = options.now ?? Date.now;

  const holdFor = (issue: LedgerIssue, sessionId: string | null, taskId: string, paused: string): Omit<StoredMonitorHold, "held"> => ({
    kind: "monitor",
    issueId: issue.id,
    code: issue.code,
    title: issue.title,
    triage: deepLinks(triagePrompt({ issue, sessionId, taskId, paused, fetchUrl: issueUrl(options.appUrl, issue.id) })).chat,
  });

  const setState = (id: string, state: string) => db.update(monitorHolds).set({ state, updatedAt: new Date(now()) }).where(eq(monitorHolds.id, id));

  /** Puts the hold on a task that's waiting on Sean. What it waited on is kept under the hold. */
  async function hold(taskId: string, hold: Omit<StoredMonitorHold, "held">): Promise<boolean> {
    const row = await tasks.load(taskId);
    if (!row || row.state !== "needs_you" || !row.waiting) return false;
    const held = row.waiting.kind === "monitor" ? row.waiting.held : row.waiting;
    return Boolean(await tasks.transition(taskId, ["needs_you"], { waiting: { ...hold, held } }));
  }

  async function stop(taskId: string, issue: LedgerIssue) {
    await tasks.append(taskId, { type: "note", message: NOTE(issue) });
    await options.runner.stop(taskId).catch((error: unknown) => {
      if (!(error instanceof TaskConflict)) throw error;
    });
  }

  const pauser = {
    /** Acts on a sweep's findings. Each task is paused once per issue: Go on is final for that issue. */
    async apply(trace: SessionTrace, findings: Finding[], issues: Map<string, LedgerIssue>): Promise<{ taskId: string; action: PauseAction }[]> {
      const done: { taskId: string; action: PauseAction }[] = [];
      for (const decision of decidePauses(trace, findings)) {
        const issue = issues.get(decision.finding.signature);
        if (!issue) continue;
        const [row] = await db
          .insert(monitorHolds)
          .values({ ownerSub: trace.ownerSub, partition: trace.partition, taskId: decision.taskId, issueId: issue.id, code: issue.code, action: decision.action, state: decision.action === "stop_at_step" ? "waiting_step" : "stopping" })
          .onConflictDoNothing()
          .returning();
        if (!row) continue;
        if (decision.action === "hold_waiting") {
          await tasks.append(decision.taskId, { type: "note", message: NOTE(issue) });
          await setState(row.id, (await hold(decision.taskId, holdFor(issue, trace.sessionId, decision.taskId, "Held it while it waited on you."))) ? "held" : "released");
        } else if (decision.action === "stop_now") await stop(decision.taskId, issue);
        done.push({ taskId: decision.taskId, action: decision.action });
      }
      await pauser.tick();
      return done;
    },

    /** Moves pauses along: stops at a step boundary, and holds a task once its run has really ended. */
    async tick(): Promise<void> {
      const open = await db.select().from(monitorHolds).where(inArray(monitorHolds.state, ["waiting_step", "stopping"]));
      for (const pause of open) {
        const task = await tasks.load(pause.taskId);
        if (!task) {
          await setState(pause.id, "released");
          continue;
        }
        const ledger = pause.partition === "work" ? options.workLedger : options.ledger;
        const issue = ledger ? (await ledger.get(pause.ownerSub, pause.issueId))?.issue : undefined;
        if (!issue) {
          await setState(pause.id, "released");
          continue;
        }
        const holding = holdFor(issue, task.sessionId, task.id, "Stopped the task at a step boundary. Its changes so far are kept.");
        if (pause.state === "waiting_step") {
          if (task.state === "running" && task.openStep !== null) continue;
          if (task.state === "running" || task.state === "queued") {
            await stop(task.id, issue);
            await setState(pause.id, "stopping");
          } else if (task.state === "needs_you") await setState(pause.id, (await hold(task.id, holding)) ? "held" : "released");
          else await setState(pause.id, "released");
          continue;
        }
        if (task.state === "stopped") {
          const moved = await tasks.transition(task.id, ["stopped"], { state: "needs_you", waiting: { ...holding, held: null }, outcome: null });
          await setState(pause.id, moved ? "held" : "released");
        } else if (task.state === "needs_you") await setState(pause.id, (await hold(task.id, holding)) ? "held" : "released");
        else if (task.state === "done" || task.state === "failed") await setState(pause.id, "released");
      }
    },

    /** Go on: puts back the question or changes it was waiting on. A stopped run has nothing to go on with. */
    async release(ownerSub: string, taskId: string): Promise<boolean> {
      const found = await tasks.get(ownerSub, taskId);
      if (!found) return false;
      const row = await tasks.load(taskId);
      if (!row || row.state !== "needs_you" || row.waiting?.kind !== "monitor") throw new TaskConflict("The monitor isn't holding it.");
      const held = row.waiting.held;
      if (!held) throw new TaskConflict("Its run was stopped, so there's nothing to go on with. Stop it, or start it again.");
      const back = held.kind === "question" ? { ...held, expiresAt: new Date(now() + QUESTION_WAIT_MS).toISOString() } : held;
      if (!(await tasks.transition(taskId, ["needs_you"], { waiting: back }))) throw new TaskConflict("It has already moved on.");
      await tasks.append(taskId, { type: "note", message: "Sean let it go on." });
      await db
        .update(monitorHolds)
        .set({ state: "released", updatedAt: new Date(now()) })
        .where(and(eq(monitorHolds.taskId, taskId), eq(monitorHolds.state, "held")));
      return true;
    },

    startTicking() {
      let busy = false;
      const timer = setInterval(() => {
        if (busy) return;
        busy = true;
        void pauser
          .tick()
          .catch((error: unknown) => console.error(`monitor pause failed: ${error instanceof Error ? error.name : "unknown"}`))
          .finally(() => (busy = false));
      }, options.tickMs ?? 2_000);
      timer.unref?.();
      return () => clearInterval(timer);
    },
  };
  return pauser;
}

export type Pauser = ReturnType<typeof createPauser>;
