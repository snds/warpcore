import { RUNNABLE_KINDS, type RunOutcome } from "@warpcore/contracts";
import type { AutomationRow, AutomationStore } from "./store";

/** What one run did, in the words a person reads, and the chat it happened in, if any. */
export type RunResult = { outcome: RunOutcome; message: string; sessionId?: string | null; taskId?: string | null; seen?: boolean };

/** A repeating automation this late for its time is skipped, not run late: missed runs never pile up as a backlog. */
export const MISSED_AFTER_MS = 60 * 60_000;
export const MISSED = "Missed its time while Warpcore was off, so it waits for the next one.";

/** Whether this sweep is too late for its slot. A one-off still runs late: skipping it would lose it. */
export function missed(row: Pick<AutomationRow, "schedule" | "nextRunAt">, now: Date): boolean {
  return row.schedule.repeat !== "once" && row.nextRunAt !== null && now.getTime() - row.nextRunAt.getTime() > MISSED_AFTER_MS;
}

/**
 * The parts that run kinds other than reminders. The app fills them in once it has built what they need (a check-in
 * needs the chat's replies), so the scheduler and the routes share one set.
 */
export type AutomationRuntime = { checkin?: (row: AutomationRow) => Promise<RunResult>; task?: (row: AutomationRow) => Promise<RunResult>; /** Scheduled work with a factory. */ factory?: (row: AutomationRow) => Promise<RunResult> };

/**
 * Runs one automation. A reminder needs no agent: its run is the notice itself. Other kinds get their runners in
 * later TH.6 slices; until then the API refuses to create them, so one only reaches here from older data.
 */
export async function runAutomation(row: AutomationRow, runtime: AutomationRuntime = {}): Promise<RunResult> {
  if (row.kind === "reminder") return { outcome: "reminded", message: row.instructions || row.title };
  if (row.kind === "checkin") return runtime.checkin ? runtime.checkin(row) : { outcome: "failed", message: "No model is connected, so the check-in couldn't ask." };
  if (row.kind === "task") {
    // Its first run waits for the person's OK: it spends money and may change a repo.
    if (!row.approved) return { outcome: "needs_approval", message: `Needs your OK before it runs: ${row.title}` };
    if (row.factoryId) return runtime.factory ? runtime.factory(row) : { outcome: "failed", message: "Factories can't run on this server." };
    return runtime.task ? runtime.task(row) : { outcome: "failed", message: "Work can't start on this server." };
  }
  return { outcome: "failed", message: `${row.kind} automations can't run yet.` };
}

export const runnable = (kind: AutomationRow["kind"]) => RUNNABLE_KINDS.includes(kind);

/**
 * TH.6's scheduler: every `everyMs` it runs whatever is due and plans each one's next time. A run that throws is
 * recorded as failed, so a broken automation can't stall the rest. Returns a stop function.
 */
export function createScheduler(options: { store: AutomationStore; runtime?: AutomationRuntime; everyMs?: number; onRun?: (ownerSub: string) => void; log?: (line: string) => void; now?: () => Date }) {
  const { store, everyMs = 30_000 } = options;
  const now = options.now ?? store.now;
  const log = options.log ?? ((line: string) => console.warn(line));
  let busy = false;

  async function tick(): Promise<number> {
    if (busy) return 0;
    busy = true;
    let ran = 0;
    try {
      for (const row of await store.due()) {
        let result: RunResult;
        try {
          result = missed(row, now()) ? { outcome: "skipped", message: MISSED, seen: true } : await runAutomation(row, options.runtime);
        } catch (e) {
          result = { outcome: "failed", message: e instanceof Error ? e.message : "It couldn't run." };
        }
        const done = await store.recordRun(row, result.outcome, result.message, row.nextRunAt, result);
        if (done) {
          ran++;
          options.onRun?.(row.ownerSub);
        }
      }
    } catch (e) {
      log(`automations: a sweep failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      busy = false;
    }
    return ran;
  }

  return {
    tick,
    start() {
      const timer = setInterval(() => void tick(), everyMs);
      timer.unref?.();
      void tick();
      return () => clearInterval(timer);
    },
  };
}
