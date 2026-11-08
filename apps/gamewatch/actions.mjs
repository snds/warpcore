// What happens on the desktop when it starts or stops gaming. This is the seam for what comes next:
//   - free the GPU: wait for in-flight requests, stop the local model server, start it again afterwards,
//     or switch to the CPU lane
//   - push alerts to the phone for each pause, migrate and resume
// Tasks pausing or moving (inf-10) isn't here: the API follows the Home Assistant sensor (apps/api/src/tasks/gaming.ts).
// Each is an object with the two methods below, added to the list the watcher is given. The watcher awaits
// them in order and logs a failure without stopping.

/**
 * @typedef {{ mode: "gaming" | "normal", game: string | null, launcher: string | null, reason: string | null, since: string | null, override: string }} Snapshot
 * @typedef {{ name: string, enterGaming(snapshot: Snapshot): Promise<void>, exitGaming(snapshot: Snapshot, why: string): Promise<void> }} Action
 */

/** Records transitions, for tests and for a dry run. */
export function recordingAction() {
  const calls = [];
  return {
    name: "recording",
    calls,
    async enterGaming(snapshot) {
      calls.push({ type: "enter", snapshot });
    },
    async exitGaming(snapshot, why) {
      calls.push({ type: "exit", snapshot, why });
    },
  };
}
