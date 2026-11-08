// What each launcher says is installed, read from its own files and registry keys. Every function here is pure:
// it takes text or bytes and returns games, so each is tested on fixture files. Reading the files and the
// registry is the OS layer's job (os.mjs).
//
// A game is { launcher, name, dir, appId? }: a running process whose executable is under `dir` is that game.

/** Valve's KeyValues text (libraryfolders.vdf, appmanifest_*.acf, registry.vdf) as nested objects. */
export function parseVdf(text) {
  const root = {};
  const stack = [root];
  const re = /"((?:[^"\\]|\\.)*)"|([{}])|\/\/[^\n]*/g;
  let pendingKey = null;
  for (let match; (match = re.exec(text)); ) {
    if (match[0].startsWith("//")) continue;
    const top = stack[stack.length - 1];
    if (match[2] === "{") {
      const child = {};
      if (pendingKey !== null) top[pendingKey] = child;
      stack.push(child);
      pendingKey = null;
    } else if (match[2] === "}") {
      if (stack.length > 1) stack.pop();
      pendingKey = null;
    } else {
      const value = match[1].replace(/\\(.)/g, "$1");
      if (pendingKey === null) pendingKey = value;
      else {
        top[pendingKey] = value;
        pendingKey = null;
      }
    }
  }
  return root;
}

const lower = (object) => Object.fromEntries(Object.entries(object ?? {}).map(([key, value]) => [key.toLowerCase(), value]));

/** Steam's library folders, from libraryfolders.vdf (old and new formats). */
export function steamLibraries(vdfText) {
  const top = lower(parseVdf(vdfText));
  const folders = top.libraryfolders ?? top.libraryfolder ?? {};
  return Object.entries(folders)
    .filter(([key]) => /^\d+$/.test(key))
    .map(([, value]) => (typeof value === "string" ? value : lower(value).path))
    .filter(Boolean);
}

/** One installed Steam app, from its appmanifest_<id>.acf, given the library it's in. */
export function steamManifest(acfText, library, join) {
  const state = lower(lower(parseVdf(acfText)).appstate);
  if (!state.appid || !state.installdir) return null;
  return { launcher: "steam", name: state.name ?? state.installdir, appId: Number(state.appid), dir: join(library, "steamapps", "common", state.installdir) };
}

/** Steam's own record of what it's running, from registry.vdf on Linux and macOS. 0 when nothing. */
export function steamRunningFromVdf(vdfText) {
  const find = (node) => {
    for (const [key, value] of Object.entries(node ?? {})) {
      if (key.toLowerCase() === "runningappid" && typeof value === "string") return Number(value) || 0;
      if (value && typeof value === "object") {
        const found = find(value);
        if (found) return found;
      }
    }
    return 0;
  };
  return find(parseVdf(vdfText));
}

/** One Epic Games Store install, from a *.item manifest. Skips Unreal Engine and other non-games. */
export function epicManifest(jsonText) {
  let item;
  try {
    item = JSON.parse(jsonText);
  } catch {
    return null;
  }
  if (!item?.InstallLocation) return null;
  const categories = (item.AppCategories ?? []).map((category) => String(category).toLowerCase());
  if (categories.length && !categories.includes("games")) return null;
  return { launcher: "epic", name: item.DisplayName ?? item.AppName ?? "Epic game", dir: item.InstallLocation };
}

/**
 * `reg query <key> /s` output as [{ key, values: { name: data } }]. Value names are lower-cased. Handles REG_SZ,
 * REG_EXPAND_SZ and REG_DWORD (as a number); others are kept as text.
 */
export function parseRegQuery(text) {
  const keys = [];
  let current = null;
  for (const raw of text.split("\n").map((line) => line.replace(/\r+$/, ""))) {
    if (/^HKEY_/i.test(raw)) {
      current = { key: raw.trim(), values: {} };
      keys.push(current);
      continue;
    }
    const value = /^\s{2,}(.+?)\s{2,}(REG_\w+)(?:\s{2,}(.*))?$/.exec(raw);
    if (!value || !current) continue;
    const [, name, type, data = ""] = value;
    current.values[name.toLowerCase()] = type === "REG_DWORD" || type === "REG_QWORD" ? Number.parseInt(data, 16) : data.trim();
  }
  return keys;
}

/** GOG Galaxy installs, from `reg query HKLM\SOFTWARE\WOW6432Node\GOG.com\Games /s`. */
export function gogGames(regText) {
  return parseRegQuery(regText)
    .filter(({ values }) => values.path && (values.gamename || values.exe))
    .map(({ values }) => ({ launcher: "gog", name: values.gamename ?? values.exe, dir: values.path }));
}

/** Ubisoft Connect installs, from `reg query HKLM\SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs /s`. */
export function ubisoftInstalls(regText) {
  return parseRegQuery(regText)
    .filter(({ values }) => values.installdir)
    .map(({ key, values }) => ({ launcher: "ubisoft", name: `Ubisoft ${key.split("\\").pop()}`, dir: values.installdir.replace(/[\\/]+$/, "") }));
}

/** Who publishes each launcher's games, as Windows' uninstall list names them. */
const PUBLISHERS = [
  { launcher: "ea", publisher: /^(electronic arts|ea )/i, launcherItself: /^ea app$|^origin$/i },
  { launcher: "battlenet", publisher: /^blizzard entertainment/i, launcherItself: /^battle\.net$/i },
  { launcher: "ubisoft", publisher: /^ubisoft/i, launcherItself: /^ubisoft connect$|^uplay$/i },
];

/**
 * EA app, Battle.net and Ubisoft games, from `reg query ...\CurrentVersion\Uninstall /s` (both the 64-bit and
 * WOW6432Node lists). Their own databases are encrypted or binary; the uninstall list names every install.
 */
export function uninstallGames(regText) {
  const games = [];
  for (const { values } of parseRegQuery(regText)) {
    if (!values.installlocation || !values.displayname || !values.publisher) continue;
    const match = PUBLISHERS.find((entry) => entry.publisher.test(values.publisher));
    if (!match || match.launcherItself.test(values.displayname)) continue;
    games.push({ launcher: match.launcher, name: values.displayname, dir: values.installlocation.replace(/[\\/]+$/, "").replace(/^"|"$/g, "") });
  }
  return games;
}

/**
 * The folders an Xbox app library lives in on one drive, from that drive's .GamingRoot file: "RGBX", four bytes,
 * then UTF-16 paths relative to the drive, each ending in a zero.
 */
export function gamingRootFolders(bytes) {
  if (bytes.length < 8 || String.fromCharCode(...bytes.subarray(0, 4)) !== "RGBX") return [];
  const text = new TextDecoder("utf-16le").decode(bytes.subarray(8));
  return text.split("\0").map((path) => path.trim()).filter(Boolean);
}

/** De-duplicated, with the longest folder first so a nested install matches before its parent. */
export function mergeLibrary(games) {
  const seen = new Map();
  for (const game of games) {
    const key = normalizePath(game.dir);
    if (key && !seen.has(key)) seen.set(key, { ...game, dir: game.dir });
  }
  return [...seen.values()].sort((a, b) => normalizePath(b.dir).length - normalizePath(a.dir).length);
}

/** For comparing paths across Windows and POSIX: forward slashes, no trailing slash, lower case. */
export function normalizePath(path) {
  return String(path ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}
