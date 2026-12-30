import type { Factories } from "../sessions/factories";
import type { AutomationRuntime } from "./scheduler";
import { STILL_GOING } from "./task-runner";

/** Scheduled work with a factory: each run is made in its project's chat, where its steps and its questions show. Only approved automations reach here. */
export function scheduledFactoryRunner(parts: { factories: Pick<Factories, "startFor">; alias: () => string | null }): NonNullable<AutomationRuntime["factory"]> {
  return async (row) => {
    const alias = parts.alias();
    if (!alias) return { outcome: "failed", message: "No model is connected, so it couldn't start." };
    const words = row.instructions || row.title;
    const made = await parts.factories.startFor(row.ownerSub, row.factoryId!, { title: row.title.replace(/…$/, ""), words, alias, timeZone: "timeZone" in row.schedule ? row.schedule.timeZone : "UTC" });
    if (made === "going") return { outcome: "skipped", message: STILL_GOING, seen: true };
    if (made === "gone") return { outcome: "failed", message: "Its factory was removed. Pick another one, or delete this." };
    return { outcome: "started", message: words, sessionId: made.sessionId };
  };
}
