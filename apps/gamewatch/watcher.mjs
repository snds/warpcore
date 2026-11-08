// The loop: probe, decide, act, publish. Everything it touches is passed in, so tests run it on a fake clock
// with a fake OS and a memory publisher.
import { DEFAULTS, detect, initialState, snapshot, step } from "./detect.mjs";

/**
 * @param {object} parts
 * @param {{ probe(): Promise<object> }} parts.system   what's running (os.systemProbe)
 * @param {() => { games: object[], counts: object }} parts.scan   the launchers' libraries (os.scanLibrary)
 * @param {{ publish(s): Promise<void>, readOverride(): Promise<string|null> }} parts.publisher
 * @param {{ read(): string|null }} [parts.localOverride]   `gamewatch override`, which wins over the publisher's unless it's auto
 * @param {import("./actions.mjs").Action[]} [parts.actions]   the seam for inf-10 to inf-12
 */
export function createWatcher({ system, scan, publisher, localOverride = { read: () => null }, actions = [], config: given = {}, now = Date.now, log = console.log }) {
  const config = { ...DEFAULTS, ...given, ignore: [...DEFAULTS.ignore, ...(given.ignore ?? [])] };
  let state = initialState();
  let library = [];
  let scannedAt = -Infinity;
  let publishedAt = -Infinity;
  let lastPublished = "";
  let timer = null;

  const note = (event, fields = {}) => log(JSON.stringify({ gamewatch: event, ...fields }));

  async function override() {
    const local = localOverride.read();
    if (local && local !== "auto") return local;
    return (await publisher.readOverride().catch(() => null)) ?? local ?? "auto";
  }

  async function tick() {
    const at = now();
    if (at - scannedAt >= config.libraryRefreshMinutes * 60_000) {
      const result = scan();
      library = result.games;
      scannedAt = at;
      note("library", { games: library.length, ...result.counts });
    }
    let probe;
    try {
      probe = await system.probe();
    } catch (error) {
      // Without a probe nothing is known: keep the state, and say so.
      note("probe failed", { why: error instanceof Error ? error.message : "unknown" });
      return state;
    }
    const result = step(state, detect(probe, library, config), await override(), config, at);
    state = result.state;
    for (const event of result.events) {
      const current = snapshot(state);
      note(event.type === "enter" ? "gaming" : "normal", { game: event.game?.name ?? null, why: event.type === "enter" ? event.game?.reason : event.reason });
      for (const action of actions) {
        try {
          if (event.type === "enter") await action.enterGaming(current);
          else await action.exitGaming(current, event.reason);
        } catch (error) {
          note("action failed", { action: action.name, why: error instanceof Error ? error.message : "unknown" });
        }
      }
    }
    const current = snapshot(state);
    const text = JSON.stringify(current);
    if (text !== lastPublished || at - publishedAt >= config.republishSeconds * 1000) {
      await publisher.publish(current).catch((error) => note("publish failed", { why: error instanceof Error ? error.message : "unknown" }));
      lastPublished = text;
      publishedAt = at;
    }
    return state;
  }

  return {
    config,
    tick,
    get state() {
      return state;
    },
    /** Polls until stop(). A slow probe delays the next poll rather than overlapping it. */
    start() {
      const loop = async () => {
        await tick().catch((error) => note("tick failed", { why: error instanceof Error ? error.message : "unknown" }));
        if (timer !== false) timer = setTimeout(loop, config.pollSeconds * 1000);
      };
      timer = null;
      void loop();
    },
    stop() {
      if (timer) clearTimeout(timer);
      timer = false;
    },
  };
}
