import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { posix, win32 } from "node:path";
import { describe, it } from "node:test";
import { epicManifest, gamingRootFolders, gogGames, mergeLibrary, parseRegQuery, parseVdf, steamLibraries, steamManifest, steamRunningFromVdf, ubisoftInstalls, uninstallGames } from "./launchers.mjs";

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const bytes = (name) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

describe("Steam", () => {
  it("reads both library folders, with Windows paths unescaped", () => {
    assert.deepEqual(steamLibraries(fixture("libraryfolders.vdf")), ["C:\\Program Files (x86)\\Steam", "D:\\SteamLibrary"]);
  });

  it("reads the old format, and skips comments and non-folder keys", () => {
    assert.deepEqual(steamLibraries(fixture("libraryfolders-old.vdf")), ["E:\\Steam Games"]);
  });

  it("turns an app manifest into a game folder", () => {
    assert.deepEqual(steamManifest(fixture("appmanifest_1091500.acf"), "D:\\SteamLibrary", win32.join), {
      launcher: "steam",
      name: "Cyberpunk 2077",
      appId: 1091500,
      dir: "D:\\SteamLibrary\\steamapps\\common\\Cyberpunk 2077",
    });
    assert.equal(steamManifest(fixture("appmanifest_427520.acf"), "/home/sean/.steam/steam", posix.join).dir, "/home/sean/.steam/steam/steamapps/common/Factorio");
    assert.equal(steamManifest('"AppState" { "name" "no folder" }', "x", posix.join), null);
  });

  it("knows what Steam is running on Linux", () => {
    assert.equal(steamRunningFromVdf(fixture("registry.vdf")), 1091500);
    assert.equal(steamRunningFromVdf('"Registry" { "RunningAppID" "0" }'), 0);
  });

  it("parses nested keys and escaped quotes", () => {
    assert.deepEqual(parseVdf('"a" { "b" "say \\"hi\\"" "c" { "d" "1" } }'), { a: { b: 'say "hi"', c: { d: "1" } } });
  });
});

describe("Epic", () => {
  it("reads a game's install folder and skips the engine", () => {
    assert.deepEqual(epicManifest(fixture("epic-game.item")), { launcher: "epic", name: "Hades", dir: "C:\\Program Files\\Epic Games\\Hades" });
    assert.equal(epicManifest(fixture("epic-engine.item")), null);
    assert.equal(epicManifest("{not json"), null);
  });
});

describe("the registry", () => {
  it("parses reg query output, with DWORDs as numbers", () => {
    const keys = parseRegQuery(fixture("gog.reg.txt"));
    assert.equal(keys.length, 2);
    assert.equal(keys[0].values.installdate, 0x67a1b2c3);
    assert.equal(keys[0].values.gamename, "The Witcher 3: Wild Hunt");
  });

  it("finds GOG games", () => {
    assert.deepEqual(gogGames(fixture("gog.reg.txt")).map((game) => [game.name, game.dir]), [
      ["The Witcher 3: Wild Hunt", "D:\\GOG Games\\The Witcher 3"],
      ["Disco Elysium", "D:\\GOG Games\\Disco Elysium"],
    ]);
  });

  it("finds Ubisoft Connect installs", () => {
    assert.deepEqual(ubisoftInstalls(fixture("ubisoft.reg.txt")), [{ launcher: "ubisoft", name: "Ubisoft 5059", dir: "D:/Ubisoft/Assassins Creed Mirage" }]);
  });

  it("finds EA, Battle.net and Ubisoft games in the uninstall list, but not the launchers or other software", () => {
    assert.deepEqual(uninstallGames(fixture("uninstall.reg.txt")), [
      { launcher: "ea", name: "STAR WARS Jedi: Survivor", dir: "D:\\EA Games\\STAR WARS Jedi Survivor" },
      { launcher: "battlenet", name: "Diablo IV", dir: "D:\\Battle.net\\Diablo IV" },
      { launcher: "ubisoft", name: "Assassin's Creed Mirage", dir: "D:\\Ubisoft\\Assassins Creed Mirage" },
    ]);
  });

  it("reads Windows line endings too", () => {
    const lf = fixture("gog.reg.txt").replace(/\r\n/g, "\n");
    assert.equal(gogGames(lf).length, 2);
    assert.equal(gogGames(lf.replace(/\n/g, "\r\n")).length, 2);
    assert.equal(gogGames(lf.replace(/\n/g, "\r\r\n")).length, 2);
  });
});

describe("Xbox", () => {
  it("reads the library folder from .GamingRoot", () => {
    assert.deepEqual(gamingRootFolders(bytes("GamingRoot.bin")), ["XboxGames"]);
    assert.deepEqual(gamingRootFolders(new Uint8Array([1, 2, 3])), []);
  });
});

describe("the merged library", () => {
  it("drops duplicates across launchers, and puts nested folders first", () => {
    const merged = mergeLibrary([
      { launcher: "ubisoft", name: "Ubisoft 5059", dir: "D:/Ubisoft/Assassins Creed Mirage" },
      { launcher: "ubisoft", name: "Assassin's Creed Mirage", dir: "D:\\Ubisoft\\Assassins Creed Mirage\\" },
      { launcher: "manual", name: "Itch", dir: "D:\\Games" },
      { launcher: "manual", name: "Nested", dir: "D:\\Games\\Nested" },
    ]);
    assert.deepEqual(merged.map((game) => game.name), ["Ubisoft 5059", "Nested", "Itch"]);
  });
});
