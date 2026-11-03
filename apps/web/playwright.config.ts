import { defineConfig } from "@playwright/test";

/** Serves the built app, so run `pnpm build` first. Uses the machine's own browser; none is downloaded. */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "*.e2e.ts",
  forbidOnly: !!process.env.CI,
  reporter: "line",
  use: {
    baseURL: "http://127.0.0.1:5191",
    channel: process.env.A11Y_BROWSER ?? (process.platform === "win32" ? "msedge" : "chrome"),
  },
  webServer: {
    command: "pnpm exec vite preview --host 127.0.0.1 --port 5191 --strictPort",
    url: "http://127.0.0.1:5191",
    reuseExistingServer: !process.env.CI,
  },
});
