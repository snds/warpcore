import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { recordingAction } from "./actions.mjs";
import { DEFAULTS, detect, gameFor, initialState, step } from "./detect.mjs";
import { parseWindowsProbe, scanLibrary } from "./os.mjs";
import { fanOut, homeAssistant, memoryPublisher } from "./publishers.mjs";
import { createWatcher } from "./watcher.mjs";

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const fixtureBytes = (name) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

/** A Windows machine made of fixture files: Steam on C: and D:, Epic, GOG, EA, Battle.net, Ubisoft and Xbox on D:. */
function fakeWindows() {
  const files = {
    "C:\\Program Files (x86)\\Steam\\steamapps\\libraryfolders.vdf": fixture("libraryfolders.vdf"),
    "C:\\Program Files (x86)\\Steam\\steamapps\\appmanifest_427520.acf": fixture("appmanifest_427520.acf"),
    "D:\\SteamLibrary\\steamapps\\appmanifest_1091500.acf": fixture("appmanifest_1091500.acf"),
    "C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests\\A.item": fixture("epic-game.item"),
    "C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests\\B.item": fixture("epic-engine.item"),
  };
  const dirs = {
    "C:\\Program Files (x86)\\Steam\\steamapps": ["libraryfolders.vdf", "appmanifest_427520.acf"],
    "D:\\SteamLibrary\\steamapps": ["appmanifest_1091500.acf", "downloading"],
    "C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests": ["A.item", "B.item"],
    "D:\\XboxGames": ["Forza Horizon 5"],
  };
  const registry = {
    "HKCU\\Software\\Valve\\Steam": "\nHKEY_CURRENT_USER\\Software\\Valve\\Steam\n    SteamPath    REG_SZ    C:/Program Files (x86)/Steam\n",
    "HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games": fixture("gog.reg.txt"),
    "HKLM\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs": fixture("ubisoft.reg.txt"),
    "HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall": fixture("uninstall.reg.txt"),
  };
  const norm = (path) => path.replace(/\//g, "\\");
  return {
    readText: (path) => files[norm(path)] ?? null,
    readBytes: (path) => (norm(path) === "D:\\.GamingRoot" ? fixtureBytes("GamingRoot.bin") : null),
    listDir: (path) => dirs[norm(path)] ?? [],
    regQuery: (key) => registry[key] ?? null,
    drives: () => ["C:\\", "D:\\"],
  };
}

const library = scanLibrary(fakeWindows(), "win32", "C:\\Users\\sean").games;
const config = { ...DEFAULTS, manual: ["Factorio.exe", "D:/Games/Itch"] };
const proc = (pid, path) => ({ pid, name: path.split(/[\\/]/).pop(), path });

describe("the library on Windows", () => {
  it("finds a game from every launcher", () => {
    const { counts, games } = scanLibrary(fakeWindows(), "win32", "C:\\Users\\sean");
    assert.deepEqual(counts, { steam: 2, epic: 1, gog: 2, ubisoft: 1, "ea+battlenet+ubisoft": 3, xbox: 1 });
    assert.deepEqual(new Set(games.map((game) => game.launcher)), new Set(["steam", "epic", "gog", "ubisoft", "ea", "battlenet", "xbox"]));
    // Ubisoft's install appears in two lists; it counts once.
    assert.equal(games.filter((game) => /Mirage/i.test(game.dir)).length, 1);
  });

  it("keeps going when a launcher's files are unreadable", () => {
    const io = { ...fakeWindows(), regQuery: () => { throw new Error("denied"); } };
    const { counts } = scanLibrary(io, "win32", "C:\\Users\\sean");
    assert.equal(counts.gog, 0);
    assert.equal(counts.epic, 1);
  });
});

describe("what counts as a game", () => {
  it("a process under any launcher's folder", () => {
    for (const path of [
      "D:\\SteamLibrary\\steamapps\\common\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe",
      "C:\\Program Files\\Epic Games\\Hades\\x64\\Hades.exe",
      "D:\\GOG Games\\The Witcher 3\\bin\\x64\\witcher3.exe",
      "D:\\EA Games\\STAR WARS Jedi Survivor\\SwGame\\Binaries\\Win64\\JediSurvivor.exe",
      "D:\\Battle.net\\Diablo IV\\Diablo IV.exe",
      "D:\\Ubisoft\\Assassins Creed Mirage\\ACMirage.exe",
      "D:\\XboxGames\\Forza Horizon 5\\Content\\ForzaHorizon5.exe",
    ]) {
      assert.ok(gameFor(proc(1, path), library, config), path);
    }
  });

  it("a name or folder on the manual list", () => {
    assert.equal(gameFor(proc(1, "C:\\Elsewhere\\Factorio.exe"), library, config).launcher, "manual");
    assert.equal(gameFor(proc(1, "D:\\Games\\Itch\\celeste\\Celeste.exe"), library, config).launcher, "manual");
  });

  it("never a launcher, a helper or ordinary software", () => {
    assert.equal(gameFor(proc(1, "C:\\Program Files (x86)\\Steam\\steam.exe"), library, config), null);
    assert.equal(gameFor(proc(1, "D:\\SteamLibrary\\steamapps\\common\\Cyberpunk 2077\\UnityCrashHandler64.exe"), library, config), null);
    assert.equal(gameFor(proc(1, "C:\\Program Files\\7-Zip\\7zFM.exe"), library, config), null);
    // A folder that only starts with a game's name isn't inside it.
    assert.equal(gameFor(proc(1, "D:\\GOG Games\\The Witcher 3 Mods\\tool.exe"), library, config), null);
  });

  it("Steam's own running app, even when the process isn't found", () => {
    const { found } = detect({ processes: [], steamRunningAppId: 1091500 }, library, config);
    assert.deepEqual(found.map((game) => game.name), ["Cyberpunk 2077"]);
  });

  it("a full-screen foreground process using the GPU heavily, but not a browser", () => {
    const probe = parseWindowsProbe(fixture("probe-windows.json"));
    assert.equal(detect({ ...probe, steamRunningAppId: 0, processes: [proc(4321, "C:\\Unknown\\Indie.exe")] }, [], config).heavy.pid, 4321);
    const browser = { processes: [proc(9, "C:\\Program Files\\Google\\Chrome\\chrome.exe")], foreground: { pid: 9, fullscreen: true }, gpu: { 9: 95 } };
    assert.equal(detect(browser, [], config).heavy, null);
    const windowed = { processes: [proc(9, "C:\\Unknown\\Indie.exe")], foreground: { pid: 9, fullscreen: false }, gpu: { 9: 95 } };
    assert.equal(detect(windowed, [], config).heavy, null);
  });

  it("reads the Windows probe's JSON", () => {
    const probe = parseWindowsProbe(fixture("probe-windows.json"));
    assert.equal(probe.processes.length, 3);
    assert.deepEqual(probe.foreground, { pid: 4321, fullscreen: true });
    assert.equal(probe.gpu[4321], 87.5);
    assert.deepEqual(parseWindowsProbe('{"processes":{"pid":"7","name":"a.exe","path":null},"foreground":{"pid":0}}').processes, [{ pid: 7, name: "a.exe", path: null }]);
  });
});

describe("the state", () => {
  const s = (seconds) => seconds * 1000;
  const none = { found: [], heavy: null };
  const steamGame = { found: [{ name: "Cyberpunk 2077", launcher: "steam", reason: "installed by its launcher", pid: 4321 }], heavy: null };

  it("waits out the grace period before leaving gaming mode, and a relaunch inside it keeps it", () => {
    let { state } = step(initialState(), steamGame, "auto", config, s(0));
    assert.equal(state.mode, "gaming");
    ({ state } = step(state, none, "auto", config, s(200)));
    assert.equal(state.mode, "gaming");
    ({ state } = step(state, steamGame, "auto", config, s(250)));
    ({ state } = step(state, none, "auto", config, s(540)));
    assert.equal(state.mode, "gaming");
    const last = step(state, none, "auto", config, s(560));
    assert.equal(last.state.mode, "normal");
    assert.deepEqual(last.events.map((event) => [event.type, event.reason]), [["exit", "no game for the grace period"]]);
  });

  it("needs heavy GPU use on more than one look", () => {
    const heavy = { found: [], heavy: { name: "Indie.exe", launcher: "unknown", reason: "full screen, 90% GPU", pid: 9 } };
    let { state } = step(initialState(), heavy, "auto", config, s(0));
    assert.equal(state.mode, "normal");
    ({ state } = step(state, { found: [], heavy: { ...heavy.heavy, pid: 10 } }, "auto", config, s(10)));
    assert.equal(state.mode, "normal", "a different process starts the count again");
    ({ state } = step(state, { found: [], heavy: { ...heavy.heavy, pid: 10 } }, "auto", config, s(20)));
    assert.equal(state.mode, "gaming");
  });

  it("follows the manual switch at once, both ways, and back to auto", () => {
    let result = step(initialState(), none, "gaming", config, s(0));
    assert.equal(result.state.mode, "gaming");
    assert.equal(result.state.game.reason, "switched on by hand");
    result = step(result.state, steamGame, "normal", config, s(10));
    assert.equal(result.state.mode, "normal");
    assert.equal(result.events[0].reason, "switched off by hand");
    result = step(result.state, steamGame, "auto", config, s(20));
    assert.equal(result.state.mode, "gaming");
    result = step(step(result.state, none, "gaming", config, s(30)).state, none, "auto", config, s(40));
    assert.equal(result.state.mode, "normal");
  });
});

describe("the watcher", () => {
  /** A fake OS whose running processes change on cue, and a clock the test moves. */
  function rig({ publisher = memoryPublisher(), local = null } = {}) {
    let clock = Date.UTC(2026, 10, 8, 20, 0, 0);
    let running = [proc(1200, "C:\\Windows\\explorer.exe")];
    let foreground = null;
    let gpu = {};
    const action = recordingAction();
    const logs = [];
    const watcher = createWatcher({
      system: { probe: async () => ({ processes: running, foreground, gpu, steamRunningAppId: 0 }) },
      scan: () => scanLibrary(fakeWindows(), "win32", "C:\\Users\\sean"),
      publisher,
      localOverride: { read: () => local },
      actions: [action],
      config: { manual: ["Factorio.exe"] },
      now: () => clock,
      log: (line) => logs.push(line),
    });
    /** Polls as the real loop would, every pollSeconds, for `seconds`. */
    const runFor = async (seconds) => {
      for (let waited = 0; waited < seconds; waited += watcher.config.pollSeconds) {
        await watcher.tick();
        clock += watcher.config.pollSeconds * 1000;
      }
    };
    return {
      watcher,
      action,
      publisher,
      logs,
      runFor,
      launch: (path, { full = false, gpuPercent = 0 } = {}) => {
        running = [...running, proc(4321, path)];
        if (full) foreground = { pid: 4321, fullscreen: true };
        gpu = { 4321: gpuPercent };
      },
      quit: () => {
        running = running.filter((process) => process.pid !== 4321);
        foreground = null;
        gpu = {};
      },
      setLocal: (value) => (local = value),
    };
  }

  it("switches to gaming mode within 45 seconds of a launcher's game starting, and tells the publisher", async () => {
    const r = rig();
    await r.runFor(30);
    r.launch("D:\\SteamLibrary\\steamapps\\common\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe");
    let waited = 0;
    while (r.watcher.state.mode !== "gaming" && waited < 60) {
      await r.runFor(r.watcher.config.pollSeconds);
      waited += r.watcher.config.pollSeconds;
    }
    assert.ok(waited <= 45, `took ${waited} s`);
    assert.equal(r.publisher.published.at(-1).mode, "gaming");
    assert.equal(r.publisher.published.at(-1).game, "Cyberpunk 2077");
    assert.deepEqual(r.action.calls.map((call) => call.type), ["enter"]);
  });

  it("catches an unknown full-screen game by its GPU use within 45 seconds", async () => {
    const r = rig();
    await r.runFor(10);
    r.launch("C:\\Unknown\\Indie.exe", { full: true, gpuPercent: 80 });
    let waited = 0;
    while (r.watcher.state.mode !== "gaming" && waited < 60) {
      await r.runFor(r.watcher.config.pollSeconds);
      waited += r.watcher.config.pollSeconds;
    }
    assert.ok(waited <= 45, `took ${waited} s`);
    assert.equal(r.publisher.published.at(-1).reason, "full screen, 80% GPU");
  });

  it("goes back to normal five minutes after the game ends, and republishes every minute meanwhile", async () => {
    const r = rig();
    r.launch("C:\\Elsewhere\\Factorio.exe");
    await r.runFor(20);
    r.quit();
    await r.runFor(290);
    assert.equal(r.watcher.state.mode, "gaming");
    await r.runFor(20);
    assert.equal(r.watcher.state.mode, "normal");
    assert.deepEqual(r.action.calls.map((call) => [call.type, call.why ?? null]), [["enter", null], ["exit", "no game for the grace period"]]);
    // 31 polls over 310 s: a change publishes at once, and the same state again at least every 60 s.
    assert.ok(r.publisher.published.length >= 6 && r.publisher.published.length <= 8, `${r.publisher.published.length} publishes`);
  });

  it("follows the phone's switch, and the local one over it", async () => {
    const r = rig();
    r.publisher.setOverride("gaming");
    await r.runFor(10);
    assert.equal(r.watcher.state.mode, "gaming");
    assert.equal(r.publisher.published.at(-1).override, "gaming");
    r.setLocal("normal");
    await r.runFor(10);
    assert.equal(r.watcher.state.mode, "normal");
  });

  it("keeps going when the probe, the publisher or an action fails", async () => {
    let calls = 0;
    const failing = { name: "broken", publish: async () => { throw new Error("offline"); }, readOverride: async () => { throw new Error("offline"); } };
    const logs = [];
    const watcher = createWatcher({
      system: { probe: async () => (++calls === 1 ? Promise.reject(new Error("powershell gone")) : { processes: [proc(1, "C:\\Elsewhere\\Factorio.exe")] }) },
      scan: () => ({ games: [], counts: {} }),
      publisher: fanOut([failing, memoryPublisher()], (line) => logs.push(line)),
      actions: [{ name: "bad", enterGaming: async () => { throw new Error("nope"); }, exitGaming: async () => {} }],
      config: { manual: ["Factorio.exe"] },
      log: (line) => logs.push(line),
    });
    await watcher.tick();
    await watcher.tick();
    assert.equal(watcher.state.mode, "gaming");
    const text = logs.join("\n");
    assert.match(text, /probe failed/);
    assert.match(text, /publish failed/);
    assert.match(text, /action failed/);
  });
});

describe("Home Assistant", () => {
  const TOKEN = "ha-token-never-logged-7d1e";
  function fakeHa(overrideState = "auto") {
    const requests = [];
    const doFetch = async (url, init) => {
      requests.push({ url, method: init.method ?? "GET", headers: init.headers, body: init.body ? JSON.parse(init.body) : null });
      if (url.endsWith("/api/states/input_select.warpcore_desktop_mode")) return new Response(JSON.stringify({ state: overrideState }), { status: 200 });
      return new Response("{}", { status: 201 });
    };
    return { requests, doFetch };
  }

  it("sets the sensor with the state and why", async () => {
    const ha = fakeHa();
    const publisher = homeAssistant({ url: "http://ha.local:8123/", env: { HA_TOKEN: TOKEN }, fetch: ha.doFetch });
    await publisher.publish({ mode: "gaming", game: "Hades", launcher: "epic", reason: "installed by its launcher", since: "2026-11-08T20:00:00.000Z", override: "auto" });
    const [request] = ha.requests;
    assert.equal(request.url, "http://ha.local:8123/api/states/sensor.warpcore_desktop");
    assert.equal(request.method, "POST");
    assert.equal(request.headers.authorization, `Bearer ${TOKEN}`);
    assert.equal(request.body.state, "gaming");
    assert.equal(request.body.attributes.game, "Hades");
    assert.equal(request.body.attributes.icon, "mdi:gamepad-variant");
  });

  it("reads the phone's switch, and ignores values it doesn't know", async () => {
    assert.equal(await homeAssistant({ url: "http://ha", env: { HA_TOKEN: TOKEN }, fetch: fakeHa("Gaming").doFetch }).readOverride(), "gaming");
    assert.equal(await homeAssistant({ url: "http://ha", env: { HA_TOKEN: TOKEN }, fetch: fakeHa("party").doFetch }).readOverride(), null);
  });

  it("does nothing without a token, says so once, and never shows the token", async () => {
    const ha = fakeHa();
    const logs = [];
    const off = homeAssistant({ url: "http://ha", env: {}, fetch: ha.doFetch, log: (line) => logs.push(line) });
    await off.publish({ mode: "normal" });
    await off.publish({ mode: "normal" });
    assert.equal(ha.requests.length, 0);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /HA_TOKEN isn't set/);

    const failing = homeAssistant({ url: "http://ha", env: { HA_TOKEN: TOKEN }, fetch: async () => new Response("no", { status: 401 }) });
    await assert.rejects(failing.publish({ mode: "normal" }), (error) => !String(error.message).includes(TOKEN) && /401/.test(error.message));
  });
});
