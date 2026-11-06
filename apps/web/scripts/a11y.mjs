// `pnpm a11y`: the browser tests, everywhere but Windows, where playwright.config.ts explains why not.
import { spawnSync } from "node:child_process";

if (process.platform === "win32" && process.env.WARPCORE_E2E_ON_WINDOWS !== "1") {
  console.log("Skipped the browser tests: on Windows they lock the signed-in account. CI runs them, so wait for it before deploying.");
  process.exit(0);
}

const run = spawnSync("pnpm", ["exec", "playwright", "test", ...process.argv.slice(2)], { stdio: "inherit", shell: process.platform === "win32" });
process.exit(run.status ?? 1);
