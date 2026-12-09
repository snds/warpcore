// `pnpm walk`: the task walkthroughs (e2e/walk-*.e2e.ts), one test per task in a screen's brief, each
// counted against the brief's step target. Never on Windows (playwright.config.ts explains why); there
// it exits 78, which the design harness reads as "skipped", never as a pass.
import { spawnSync } from "node:child_process";

if (process.platform === "win32" && process.env.WARPCORE_E2E_ON_WINDOWS !== "1") {
  console.log("Skipped the walkthroughs: on Windows the browser tests lock the signed-in account. CI runs them.");
  process.exit(78);
}

// Only the walkthrough files; anything passed (-g "SCR-home", --reporter=line) narrows or shapes the run.
const run = spawnSync("pnpm", ["exec", "playwright", "test", "walk-", ...process.argv.slice(2)], { stdio: "inherit", shell: process.platform === "win32" });
process.exit(run.status ?? 1);
