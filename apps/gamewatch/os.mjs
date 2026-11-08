// The thin layer that touches the OS. Two jobs:
//   scanLibrary(io, platform, home)  what each launcher has installed, through `io`, so tests pass a fake
//   systemProbe(platform)            what's running now: processes, the foreground window, GPU use per process,
//                                    Steam's running app
// Windows is the full version. Linux and macOS get processes and Steam, and no full-screen or GPU signal yet,
// which only turns that one signal off.
import { execFile, execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, posix, win32 } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { epicManifest, gamingRootFolders, gogGames, mergeLibrary, parseRegQuery, steamLibraries, steamManifest, steamRunningFromVdf, ubisoftInstalls, uninstallGames } from "./launchers.mjs";

const REG = {
  steam: "HKCU\\Software\\Valve\\Steam",
  gog: "HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games",
  ubisoft: "HKLM\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs",
  uninstall: ["HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall", "HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall"],
};

/** Steam's own folder on each platform. */
function steamRoots(io, platform, home) {
  if (platform === "win32") {
    const reg = io.regQuery(REG.steam);
    const fromReg = reg ? parseRegQuery(reg).find((key) => key.values.steampath)?.values.steampath : null;
    return [fromReg, "C:/Program Files (x86)/Steam"].filter(Boolean);
  }
  if (platform === "darwin") return [`${home}/Library/Application Support/Steam`];
  return [`${home}/.steam/steam`, `${home}/.local/share/Steam`, `${home}/.var/app/com.valvesoftware.Steam/.local/share/Steam`];
}

/**
 * Every installed game the launchers know about. `io` has readText(path), readBytes(path), listDir(path),
 * regQuery(key) and drives(); each returns null or [] when there's nothing, never throws. A launcher that fails
 * is counted as 0, never stops the others.
 */
export function scanLibrary(io, platform = process.platform, home = homedir()) {
  const path = platform === "win32" ? win32 : posix;
  const games = [];
  const counts = {};
  const source = (name, read) => {
    try {
      const found = read();
      counts[name] = found.length;
      games.push(...found);
    } catch {
      counts[name] = 0;
    }
  };

  source("steam", () => {
    const found = [];
    for (const root of steamRoots(io, platform, home)) {
      const vdf = io.readText(path.join(root, "steamapps", "libraryfolders.vdf"));
      const libraries = vdf ? steamLibraries(vdf) : [];
      for (const library of libraries.length ? libraries : [root]) {
        for (const name of io.listDir(path.join(library, "steamapps"))) {
          if (!/^appmanifest_\d+\.acf$/i.test(name)) continue;
          const text = io.readText(path.join(library, "steamapps", name));
          const game = text && steamManifest(text, library, path.join);
          if (game) found.push(game);
        }
      }
      if (found.length) break;
    }
    return found;
  });

  source("epic", () => {
    const dir = platform === "win32" ? "C:/ProgramData/Epic/EpicGamesLauncher/Data/Manifests" : `${home}/Library/Application Support/Epic/EpicGamesLauncher/Data/Manifests`;
    if (platform === "linux") return [];
    return io
      .listDir(dir)
      .filter((name) => name.toLowerCase().endsWith(".item"))
      .map((name) => io.readText(path.join(dir, name)))
      .map((text) => (text ? epicManifest(text) : null))
      .filter(Boolean);
  });

  if (platform === "win32") {
    source("gog", () => gogGames(io.regQuery(REG.gog) ?? ""));
    source("ubisoft", () => ubisoftInstalls(io.regQuery(REG.ubisoft) ?? ""));
    source("ea+battlenet+ubisoft", () => REG.uninstall.flatMap((key) => uninstallGames(io.regQuery(key) ?? "")));
    source("xbox", () => {
      const found = [];
      for (const drive of io.drives()) {
        const bytes = io.readBytes(path.join(drive, ".GamingRoot"));
        if (!bytes) continue;
        for (const folder of gamingRootFolders(bytes)) {
          const root = path.join(drive, folder);
          for (const name of io.listDir(root)) found.push({ launcher: "xbox", name, dir: path.join(root, name) });
        }
      }
      return found;
    });
  }
  return { games: mergeLibrary(games), counts };
}

/** The real io for scanLibrary. */
export function realIo(platform = process.platform) {
  return {
    readText: (file) => {
      try {
        return readFileSync(file, "utf8");
      } catch {
        return null;
      }
    },
    readBytes: (file) => {
      try {
        return new Uint8Array(readFileSync(file));
      } catch {
        return null;
      }
    },
    listDir: (dir) => {
      try {
        return readdirSync(dir);
      } catch {
        return [];
      }
    },
    regQuery: (key) => {
      if (platform !== "win32") return null;
      try {
        return execFileSyncQuiet("reg", ["query", key, "/s"]);
      } catch {
        return null;
      }
    },
    drives: () => (platform === "win32" ? "CDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((letter) => `${letter}:\\`).filter((drive) => existsSync(drive)) : []),
  };
}

const execFileSyncQuiet = (file, args) => execFileSync(file, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true, maxBuffer: 32 * 1024 * 1024 });

/**
 * What's running now. Returns { probe(): Promise<Probe>, close() }, where a Probe is
 * { processes: [{ pid, name, path }], foreground: { pid, fullscreen } | null, gpu: { [pid]: percent } | null, steamRunningAppId }.
 */
export function systemProbe(platform = process.platform, home = homedir()) {
  if (platform === "win32") return windowsProbe();
  return {
    async probe() {
      return { processes: platform === "linux" ? linuxProcesses() : await macProcesses(), foreground: null, gpu: null, steamRunningAppId: posixSteamRunning(home) };
    },
    close() {},
  };
}

/** One long-lived PowerShell, so its C# compiles once; each probe is one line in, one JSON line out. */
function windowsProbe() {
  const script = join(dirname(fileURLToPath(import.meta.url)), "probe.ps1");
  let child = null;
  let lines = null;
  const waiting = [];
  const start = () => {
    child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => waiting.shift()?.resolve(line));
    child.on("exit", () => {
      child = null;
      for (const pending of waiting.splice(0)) pending.reject(new Error("the probe stopped"));
    });
  };
  return {
    async probe() {
      if (!child) start();
      const line = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("the probe took too long")), 30_000);
        waiting.push({ resolve: (value) => (clearTimeout(timer), resolve(value)), reject: (error) => (clearTimeout(timer), reject(error)) });
        child.stdin.write("probe\n");
      });
      return parseWindowsProbe(line);
    },
    close() {
      child?.stdin.end();
      child?.kill();
    },
  };
}

/** probe.ps1's JSON line, made safe: numbers where numbers belong, lists where lists belong. */
export function parseWindowsProbe(line) {
  const raw = JSON.parse(line);
  const processes = [].concat(raw.processes ?? []).map((process) => ({ pid: Number(process.pid), name: process.name ?? null, path: process.path ?? null }));
  const gpu = Object.fromEntries(Object.entries(raw.gpu ?? {}).map(([pid, value]) => [Number(pid), Number(value) || 0]));
  const foreground = raw.foreground?.pid ? { pid: Number(raw.foreground.pid), fullscreen: Boolean(raw.foreground.fullscreen) } : null;
  return { processes, foreground, gpu, steamRunningAppId: Number(raw.steamRunningAppId) || 0 };
}

function linuxProcesses() {
  const processes = [];
  for (const entry of readdirSync("/proc")) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const path = readlinkSync(`/proc/${entry}/exe`);
      processes.push({ pid: Number(entry), name: posix.basename(path), path });
    } catch {
      // Gone, or another user's.
    }
  }
  return processes;
}

const macProcesses = () =>
  new Promise((resolve) =>
    execFile("ps", ["-axo", "pid=,comm="], { encoding: "utf8" }, (error, stdout) => {
      if (error) return resolve([]);
      resolve(
        stdout
          .split("\n")
          .map((line) => /^\s*(\d+)\s+(.+)$/.exec(line))
          .filter(Boolean)
          .map(([, pid, path]) => ({ pid: Number(pid), name: posix.basename(path), path })),
      );
    }),
  );

function posixSteamRunning(home) {
  for (const file of [`${home}/.steam/registry.vdf`, `${home}/.steam/steam/registry.vdf`]) {
    try {
      return steamRunningFromVdf(readFileSync(file, "utf8"));
    } catch {
      // Not there.
    }
  }
  return 0;
}
