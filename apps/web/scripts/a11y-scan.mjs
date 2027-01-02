// `pnpm a11y:scan`: the browser tests without the phone's speed budgets, for the design harness's
// accessibility checks (UI-05, UI-06). The budgets time the page, so a busy machine fails them, and that says
// nothing about accessibility. `pnpm a11y` still runs everything. Never on Windows (playwright.config.ts
// explains why); there it exits 78, which the design harness reads as "skipped", never as a pass.
import { spawnSync } from "node:child_process";

if (process.platform === "win32" && process.env.WARPCORE_E2E_ON_WINDOWS !== "1") {
  console.log("Skipped the accessibility scan: on Windows the browser tests lock the signed-in account. CI runs them.");
  process.exit(78);
}

// The name of the budgets' group in e2e/perf.e2e.ts, as CI leaves it out too (.github/workflows/ci.yml).
const run = spawnSync("pnpm", ["exec", "playwright", "test", "--grep-invert", "on a mid-range phone", ...process.argv.slice(2)], { stdio: "inherit" });
process.exit(run.status ?? 1);
