// `pnpm shots [--out <folder>] [playwright options]`: builds the app, then takes a picture of every main screen,
// on a desktop and a phone, in light and dark (e2e/shots). Never on Windows, where playwright.config.ts explains why not.
//
// Pictures go to apps/web/test-results/screens, which the next browser-test run clears; `--out` keeps them
// somewhere else. Anything after that goes to Playwright, such as `-g tasks` for the screens with "tasks" in their name.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform === "win32" && process.env.WARPCORE_E2E_ON_WINDOWS !== "1") {
  console.error("No pictures on Windows: the browser they need locks the signed-in account. Take them on a Mac or in a Linux container.");
  process.exit(1);
}

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const at = args.indexOf("--out");
// A relative folder is from where the command was typed, which pnpm keeps in INIT_CWD.
const out = at === -1 ? resolve(web, "test-results/screens") : resolve(process.env.INIT_CWD ?? process.cwd(), args.splice(at, 2)[1] ?? "");

const run = (command, commandArgs, env = process.env) => spawnSync(command, commandArgs, { cwd: web, env, stdio: "inherit", shell: process.platform === "win32" }).status ?? 1;

const built = run("pnpm", ["run", "build"]);
if (built !== 0) process.exit(built);

mkdirSync(out, { recursive: true });
const status = run("pnpm", ["exec", "playwright", "test", "--config", "playwright.shots.config.ts", ...args], { ...process.env, SHOTS_OUT: out });
console.log(status === 0 ? `Pictures are in ${out}` : "Some pictures weren't taken. The list above says which screen stopped.");
process.exit(status);
