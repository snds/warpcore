#!/usr/bin/env node
// gamewatch: tells Home Assistant when the desktop is gaming.
//
//   gamewatch run [--config FILE]          watch, until stopped
//   gamewatch scan [--config FILE]         list what each launcher has installed, and exit
//   gamewatch probe                        what it sees running right now (processes counted, not listed)
//   gamewatch override auto|gaming|normal  the manual switch, on this machine
//
// The config file (default ~/.warpcore/gamewatch.json) is the compute profile; gamewatch.example.json has every key.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DEFAULTS } from "./detect.mjs";
import { realIo, scanLibrary, systemProbe } from "./os.mjs";
import { consolePublisher, fanOut, homeAssistant, overrideFile } from "./publishers.mjs";
import { createWatcher } from "./watcher.mjs";

const home = homedir();
const OVERRIDE_PATH = join(home, ".warpcore", "gamewatch-override");

export function loadConfig(path = join(home, ".warpcore", "gamewatch.json")) {
  if (!existsSync(path)) return {};
  return JSON.parse(readFileSync(path, "utf8"));
}

function option(argv, name) {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

async function main(argv) {
  const [command] = argv;
  const config = loadConfig(option(argv, "--config"));
  if (command === "override") {
    overrideFile(OVERRIDE_PATH).write(argv[1]);
    console.log(`Manual switch: ${argv[1]}. The watcher picks it up on its next look.`);
    return 0;
  }
  if (command === "scan") {
    const { games, counts } = scanLibrary(realIo());
    for (const game of games) console.log(`${game.launcher.padEnd(10)} ${game.name}  (${game.dir})`);
    console.log(JSON.stringify(counts));
    return 0;
  }
  if (command === "probe") {
    const system = systemProbe();
    const probe = await system.probe();
    system.close();
    console.log(JSON.stringify({ processes: probe.processes.length, foreground: probe.foreground, gpuProcesses: Object.keys(probe.gpu ?? {}).length, steamRunningAppId: probe.steamRunningAppId }));
    return 0;
  }
  if (command === "run") {
    const publishers = [consolePublisher()];
    if (config.homeAssistant?.url) publishers.push(homeAssistant(config.homeAssistant));
    const system = systemProbe();
    const watcher = createWatcher({ system, scan: () => scanLibrary(realIo()), publisher: fanOut(publishers), localOverride: overrideFile(OVERRIDE_PATH), config });
    const stop = () => {
      watcher.stop();
      system.close();
      process.exit(0);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    console.log(JSON.stringify({ gamewatch: "started", pollSeconds: watcher.config.pollSeconds, homeAssistant: Boolean(config.homeAssistant?.url) }));
    watcher.start();
    return null;
  }
  console.log("gamewatch run | scan | probe | override auto|gaming|normal   [--config FILE]");
  console.log(`Defaults: ${JSON.stringify({ ...DEFAULTS, ignore: `${DEFAULTS.ignore.length} names` })}`);
  return command ? 2 : 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).then(
    (code) => {
      if (code !== null) process.exitCode = code;
    },
    (error) => {
      console.error(`gamewatch: ${error instanceof Error ? error.message : "failed"}`);
      process.exitCode = 1;
    },
  );
}
