import { RUNNABLE_KINDS, type RunOutcome } from "@warpcore/contracts";
import type { AutomationRow, AutomationStore } from "./store";

/** What one run did, in the words a person reads. */
export type RunResult = { outcome: RunOutcome; message: string };

/**
 * Runs one automation. A reminder needs no agent: its run is the notice itself. Other kinds get their runners in
 * later TH.6 slices; until then the API refuses to create them, so one only reaches here from older data.
 */
export async function runAutomation(row: AutomationRow): Promise<RunResult> {
  if (row.kind === "reminder") return { outcome: "reminded", message: row.instructions || row.title };
  return { outcome: "failed", message: `${row.kind} automations can't run yet.` };
}

export const runnable = (kind: AutomationRow["kind"]) => RUNNABLE_KINDS.includes(kind);

/**
 * TH.6's scheduler: every `everyMs` it runs whatever is due and plans each one's next time. A run that throws is
 * recorded as failed, so a broken automation can't stall the rest. Returns a stop function.
 */
export function createScheduler(options: { store: AutomationStore; everyMs?: number; onRun?: (ownerSub: string) => void; log?: (line: string) => void }) {
  const { store, everyMs = 30_000 } = options;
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
          result = await runAutomation(row);
        } catch (e) {
          result = { outcome: "failed", message: e instanceof Error ? e.message : "It couldn't run." };
        }
        const done = await store.recordRun(row, result.outcome, result.message, row.nextRunAt);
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
