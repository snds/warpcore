// `pnpm measure`: what the design harness measures in the built app (run `pnpm build` first).
// 1. The crawl (e2e/harness-crawl.e2e.ts): every address the code answers, and every place a person
//    can click to from Home, with its words and what opens in place on it, on a laptop and on a phone. 2. The flow walkthroughs (e2e/walk-flows.e2e.ts), each
//    flow end to end and each listed failure recovered. Results go to .design-harness/measured/ at the
//    repo root, stamped with the commit. Never on Windows (playwright.config.ts explains why); there it
//    exits 78, which the design harness reads as "skipped", never as a pass.
import { spawnSync } from "node:child_process";

if (process.platform === "win32" && process.env.WARPCORE_E2E_ON_WINDOWS !== "1") {
  console.log("Skipped measuring: on Windows the browser tests lock the signed-in account. CI runs them.");
  process.exit(78);
}

const env = { ...process.env, WARPCORE_MEASURE: "1" };
const crawl = spawnSync("pnpm", ["exec", "playwright", "test", "harness-crawl", ...process.argv.slice(2)], { stdio: "inherit", env });
// Flows that fail are findings, written down for the harness; the run still ends in the crawl's status.
spawnSync("pnpm", ["exec", "playwright", "test", "walk-flows", ...process.argv.slice(2)], { stdio: "inherit", env });
process.exit(crawl.status ?? 1);
