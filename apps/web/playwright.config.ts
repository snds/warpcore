import { defineConfig } from "@playwright/test";

/**
 * On Windows, Edge started with a fresh profile tries to sign in to the Windows account, which fails
 * as a bad password. Ten of those lock the account: on 2026-11-06 a test run did so five times in two
 * hours, leaving Sean unable to sign in. So these run in CI, on Linux, and never here by accident.
 */
if (process.platform === "win32" && process.env.WARPCORE_E2E_ON_WINDOWS !== "1") {
  throw new Error("Browser tests lock the Windows account, so they run in CI. Set WARPCORE_E2E_ON_WINDOWS=1 only with a throwaway account.");
}

/** Serves the built app, so run `pnpm build` first. Uses the machine's own browser; none is downloaded. */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "*.e2e.ts",
  forbidOnly: !!process.env.CI,
  reporter: "line",
  use: {
    baseURL: "http://127.0.0.1:5191",
    channel: process.env.A11Y_BROWSER ?? (process.platform === "win32" ? "msedge" : "chrome"),
    // A service worker answers some requests before page.route can see them. The offline tests turn it on.
    serviceWorkers: "block",
  },
  webServer: [
    {
      command: "pnpm exec vite preview --host 127.0.0.1 --port 5191 --strictPort",
      url: "http://127.0.0.1:5191",
      reuseExistingServer: !process.env.CI,
    },
    // The artifact host, as a second origin. Same host, other port: cookies ignore ports, so the app's
    // cookies do reach it, which is the harder case for the isolation tests (e2e/artifacts.e2e.ts).
    {
      command: "node ../artifacts/server.mjs",
      url: "http://127.0.0.1:5192/health",
      env: { HOST: "127.0.0.1", PORT: "5192", ARTIFACT_APP_ORIGINS: "http://127.0.0.1:5191" },
      reuseExistingServer: !process.env.CI,
    },
  ],
});
