// What happens when the desktop starts or stops gaming. This is the seam for what comes next:
//   inf-10  free the GPU: wait for in-flight requests, stop the local model server, start it again afterwards,
//           or switch to the CPU lane
//   inf-11  pause or migrate running jobs, and resume them
//   inf-12  push alerts to the phone for each pause, migrate and resume
// Each is an object with the two methods below, added to the list the watcher is given. The watcher awaits
// them in order and logs a failure without stopping. This item builds none of them.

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
