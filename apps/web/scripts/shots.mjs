// `pnpm shots [--out <folder>] [--sizes <names>] [--sean [--after-merge]] [playwright options]`: builds the app,
// then takes a picture of every screen in e2e/shots/scenes, at each scene's sizes, in light and dark. Never on
// Windows, where playwright.config.ts explains why not.
//
// The default run writes `<scene>-<size>-<light|dark>.png` to apps/web/test-results/screens, which the next
// browser-test run clears; `--out` keeps them somewhere else. `--sizes phone` (or desktop, medium, short, or a
// comma list) takes only those. `--sean` takes Sean's pictures instead: twice the pixel density, named
// `<kind>/<area>--<screen>__<size>__<graphite|stone>.png`, in SHOTS_SEAN_OUT (or `--out`), never at medium width,
// and without the scenes marked after-merge unless `--after-merge` is passed too. Anything else goes to
// Playwright, such as `-g tasks` for the scenes with "tasks" in their title. WARPCORE_E2E_PORT moves the servers.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform === "win32" && process.env.WARPCORE_E2E_ON_WINDOWS !== "1") {
  console.error("No pictures on Windows: the browser they need locks the signed-in account. Take them on a Mac or in a Linux container.");
  process.exit(1);
}

/** Where Sean's pictures go when SHOTS_SEAN_OUT isn't set: the 2026-11 redesign's hand-off folder, which the orchestrating session sends on. */
const SEAN_FOLDER = "/tmp/claude-0/-home-user/da7340b1-c120-5868-b00d-b7a26c289ebf/scratchpad/shots/built/warpcore";
const SIZE_NAMES = ["phone", "desktop", "medium", "short"];

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);

/** Takes `--name value` or `--name=value` out of the arguments; null when it isn't there. */
function option(name) {
  const at = args.findIndex((arg) => arg === name || arg.startsWith(`${name}=`));
  if (at === -1) return null;
  const [given] = args.splice(at, 1);
  if (given.includes("=")) return given.slice(name.length + 1);
  const value = args[at];
  if (value === undefined || value.startsWith("-")) fail(`${name} needs a value.`);
  args.splice(at, 1);
  return value;
}
/** Takes `--name` out of the arguments; whether it was there. */
function flag(name) {
  const at = args.indexOf(name);
  if (at !== -1) args.splice(at, 1);
  return at !== -1;
}
function fail(message) {
  console.error(message);
  process.exit(2);
}

const sean = flag("--sean");
const afterMerge = flag("--after-merge");
const sizes = option("--sizes");
const outArg = option("--out");

if (afterMerge && !sean) fail("--after-merge only means something with --sean: the default run takes every scene.");
const wanted = sizes === null ? null : sizes.split(",").map((size) => size.trim());
for (const size of wanted ?? []) {
  if (!SIZE_NAMES.includes(size)) fail(`--sizes takes ${SIZE_NAMES.join(", ")}, not "${size}".`);
  if (sean && size === "medium") fail("Medium pictures never go to Sean's folder. Take them without --sean.");
}

// A relative folder is from where the command was typed, which pnpm keeps in INIT_CWD.
const fromTyped = (folder) => resolve(process.env.INIT_CWD ?? process.cwd(), folder);
const out = outArg !== null ? fromTyped(outArg) : sean ? fromTyped(process.env.SHOTS_SEAN_OUT || SEAN_FOLDER) : resolve(web, "test-results/screens");

const run = (command, commandArgs, env = process.env) => spawnSync(command, commandArgs, { cwd: web, env, stdio: "inherit", shell: process.platform === "win32" }).status ?? 1;

const built = run("pnpm", ["run", "build"]);
if (built !== 0) process.exit(built);

mkdirSync(out, { recursive: true });
const env = { ...process.env, SHOTS_OUT: out, SHOTS_SEAN: sean ? "1" : "", SHOTS_AFTER_MERGE: afterMerge ? "1" : "", SHOTS_SIZES: wanted ? wanted.join(",") : "" };
const status = run("pnpm", ["exec", "playwright", "test", "--config", "playwright.shots.config.ts", ...args], env);
console.log(status === 0 ? `Pictures are in ${out}` : "Some pictures weren't taken. The list above says which screen stopped.");
process.exit(status);
