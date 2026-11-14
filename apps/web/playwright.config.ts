import { defineConfig } from "@playwright/test";
import { APP_ORIGIN, APP_PORT, ARTIFACT_ORIGIN, ARTIFACT_PORT } from "./e2e/support/ports";

/**
 * On Windows, Edge started with a fresh profile tries to sign in to the Windows account, which fails
 * as a bad password. Ten of those lock the account: on 2026-11-06 a test run did so five times in two
 * hours, leaving Sean unable to sign in. So these run in CI, on Linux, and never here by accident.
 */
if (process.platform === "win32" && process.env.WARPCORE_E2E_ON_WINDOWS !== "1") {
  throw new Error("Browser tests lock the Windows account, so they run in CI. Set WARPCORE_E2E_ON_WINDOWS=1 only with a throwaway account.");
}

/**
 * Serves the built app, so run `pnpm build` first. Uses the machine's own browser; none is downloaded. The app is
 * on WARPCORE_E2E_PORT (5191 when unset) and the artifact host on the port after it (e2e/support/ports.ts).
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "*.e2e.ts",
  forbidOnly: !!process.env.CI,
  reporter: "line",
  use: {
    baseURL: APP_ORIGIN,
    channel: process.env.A11Y_BROWSER ?? (process.platform === "win32" ? "msedge" : "chrome"),
    // A service worker answers some requests before page.route can see them. The offline tests turn it on.
    serviceWorkers: "block",
  },
  webServer: [
    {
      command: `pnpm exec vite preview --host 127.0.0.1 --port ${APP_PORT} --strictPort`,
      url: APP_ORIGIN,
      reuseExistingServer: !process.env.CI,
    },
    // The artifact host, as a second origin. Same host, other port: cookies ignore ports, so the app's
    // cookies do reach it, which is the harder case for the isolation tests (e2e/artifacts.e2e.ts).
    {
      command: "node ../artifacts/server.mjs",
      url: `${ARTIFACT_ORIGIN}/health`,
      env: { HOST: "127.0.0.1", PORT: String(ARTIFACT_PORT), ARTIFACT_APP_ORIGINS: APP_ORIGIN },
      reuseExistingServer: !process.env.CI,
    },
  ],
});
