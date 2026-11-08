// Deciding whether the desktop is gaming. Pure: a probe of what's running goes in, a state and its transitions
// come out, so every rule is tested without an OS.
import { normalizePath } from "./launchers.mjs";

/** The watcher's settings, all overridable from gamewatch.json (the compute profile). */
export const DEFAULTS = {
  /** How often to look. With heavySamples, a game found only by its GPU use is caught within 2 polls. */
  pollSeconds: 10,
  /** Stay in gaming mode this long after the game has gone: people relaunch. */
  exitGraceSeconds: 300,
  /** A full-screen foreground process using this much of the GPU's 3D engine counts as a game... */
  heavyGpuPercent: 50,
  /** ...once it has done so this many polls running. */
  heavySamples: 2,
  /** Rescan the launchers' libraries this often, for new installs. */
  libraryRefreshMinutes: 10,
  /** Republish the state this often even when nothing changed. Home Assistant forgets a pushed state on restart. */
  republishSeconds: 60,
  /** Executable names or folders that are always games. */
  manual: [],
  /** Executable names that are never games, whatever they do: launchers, helpers, browsers, video, capture. */
  ignore: [
    "steam.exe", "steamwebhelper.exe", "epicgameslauncher.exe", "galaxyclient.exe", "eadesktop.exe", "battle.net.exe", "upc.exe", "ubisoftconnect.exe",
    "gamebar.exe", "xboxpcapp.exe", "crashreportclient.exe", "unitycrashhandler64.exe", "easyanticheat.exe", "easyanticheat_eos.exe", "beservice.exe",
    "chrome.exe", "msedge.exe", "firefox.exe", "brave.exe", "vivaldi.exe", "opera.exe", "arc.exe", "vlc.exe", "mpv.exe", "mpc-hc64.exe", "potplayermini64.exe",
    "obs64.exe", "obs", "dwm.exe", "explorer.exe", "teams.exe", "ms-teams.exe", "zoom.exe", "discord.exe", "nvidia app.exe", "nvcontainer.exe", "blender.exe", "davinci resolve.exe",
    "resolve.exe", "photoshop.exe", "premiere pro.exe", "ollama.exe", "ollama_llama_server.exe", "llama-server.exe", "python.exe", "node.exe",
  ],
};

const exeName = (process) => String(process.name || (process.path ?? "").split(/[\\/]/).pop() || "").toLowerCase();

/**
 * The game a process is, or null. In order: never the ignored, then a manual entry, then under a launcher's
 * install folder. `library` comes from mergeLibrary, longest folder first.
 */
export function gameFor(process, library, config) {
  const name = exeName(process);
  if (!name || config.ignore.some((entry) => entry.toLowerCase() === name)) return null;
  const path = normalizePath(process.path);
  for (const entry of config.manual) {
    const wanted = entry.toLowerCase();
    if (wanted === name || (path && /[\\/]/.test(entry) && path.startsWith(`${normalizePath(entry)}/`))) {
      return { name: process.name ?? entry, launcher: "manual", reason: "manual list", pid: process.pid };
    }
  }
  if (!path) return null;
  const game = library.find((entry) => path.startsWith(`${normalizePath(entry.dir)}/`));
  return game ? { name: game.name, launcher: game.launcher, reason: "installed by its launcher", pid: process.pid } : null;
}

/**
 * Everything a probe says about games: processes under a launcher's folders or on the manual list, Steam's own
 * running app, and the one full-screen GPU-heavy candidate, which the state machine confirms over several polls.
 */
export function detect(probe, library, config) {
  const found = [];
  for (const process of probe.processes ?? []) {
    const game = gameFor(process, library, config);
    if (game) found.push(game);
  }
  if (probe.steamRunningAppId) {
    const game = library.find((entry) => entry.launcher === "steam" && entry.appId === probe.steamRunningAppId);
    found.push({ name: game?.name ?? `Steam app ${probe.steamRunningAppId}`, launcher: "steam", reason: "Steam says it's running", pid: null });
  }
  let heavy = null;
  const fg = probe.foreground;
  if (fg?.pid && fg.fullscreen) {
    const process = (probe.processes ?? []).find((candidate) => candidate.pid === fg.pid);
    const ignored = process && config.ignore.some((entry) => entry.toLowerCase() === exeName(process));
    const gpu = probe.gpu?.[fg.pid] ?? probe.gpu?.[String(fg.pid)] ?? 0;
    if (process && !ignored && gpu >= config.heavyGpuPercent) heavy = { name: process.name, launcher: "unknown", reason: `full screen, ${Math.round(gpu)}% GPU`, pid: process.pid };
  }
  return { found, heavy };
}

export const OVERRIDES = ["auto", "gaming", "normal"];

/** The starting state. */
export const initialState = () => ({ mode: "normal", game: null, since: null, lastSeen: null, heavy: null, override: "auto" });

/**
 * One poll. Returns the next state and its transitions ("enter" or "exit", with the game and why).
 * - A manual override wins at once, both ways.
 * - A game from a launcher, the manual list or Steam enters gaming mode on the poll that sees it.
 * - A full-screen GPU-heavy process has to be seen config.heavySamples polls running first.
 * - Gaming mode ends config.exitGraceSeconds after the last game was seen.
 */
export function step(state, { found, heavy }, override, config, now) {
  const next = { ...state, override: OVERRIDES.includes(override) ? override : "auto" };
  const events = [];
  const enter = (game) => {
    next.mode = "gaming";
    next.game = game;
    next.since = now;
    events.push({ type: "enter", game, at: now });
  };
  const exit = (reason) => {
    events.push({ type: "exit", game: next.game, reason, at: now });
    next.mode = "normal";
    next.game = null;
    next.since = now;
  };

  // Heavy use is only believed once it lasts.
  if (heavy) next.heavy = state.heavy?.pid === heavy.pid ? { ...heavy, count: state.heavy.count + 1 } : { ...heavy, count: 1 };
  else next.heavy = null;
  const confirmed = [...found, ...(next.heavy && next.heavy.count >= config.heavySamples ? [next.heavy] : [])];
  if (confirmed.length) next.lastSeen = now;

  if (next.override === "gaming") {
    if (state.mode !== "gaming" || state.game?.launcher !== "manual") {
      if (state.mode === "gaming") next.game = { name: "Manual", launcher: "manual", reason: "switched on by hand", pid: null };
      else enter({ name: "Manual", launcher: "manual", reason: "switched on by hand", pid: null });
    }
    return { state: next, events };
  }
  if (next.override === "normal") {
    if (state.mode === "gaming") exit("switched off by hand");
    return { state: next, events };
  }

  // Auto. Coming off a manual "gaming", detection takes over from here.
  if (state.mode === "gaming" && state.game?.launcher === "manual" && state.override === "gaming" && !confirmed.length) {
    exit("manual switch set back to auto");
    return { state: next, events };
  }
  if (state.mode !== "gaming" && confirmed.length) enter(confirmed[0]);
  else if (state.mode === "gaming" && confirmed.length && confirmed[0].name !== state.game?.name) next.game = confirmed[0];
  else if (state.mode === "gaming" && !confirmed.length && now - (next.lastSeen ?? 0) >= config.exitGraceSeconds * 1000) exit("no game for the grace period");
  return { state: next, events };
}

/** What the publisher sends: the state and why, never anything about other processes. */
export function snapshot(state) {
  return {
    mode: state.mode,
    game: state.game?.name ?? null,
    launcher: state.game?.launcher ?? null,
    reason: state.game?.reason ?? null,
    since: state.since ? new Date(state.since).toISOString() : null,
    override: state.override,
  };
}
