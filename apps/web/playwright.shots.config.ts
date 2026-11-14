import { defineConfig } from "@playwright/test";
import browserTests from "./playwright.config";

/**
 * `pnpm shots`: pictures of every screen (e2e/shots). The same built app, servers, ports (WARPCORE_E2E_PORT) and
 * browser as the browser tests, and the same reason never to run on Windows. Kept apart from them so `pnpm check`
 * takes no longer.
 */
export default defineConfig({
  ...browserTests,
  testDir: "./e2e/shots",
  testMatch: "*.shots.ts",
  // Its own folder, cleared before each run, so a run never clears what the browser tests left beside it.
  outputDir: "test-results/screens",
  fullyParallel: true,
});
