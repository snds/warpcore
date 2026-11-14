import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig(({ command }) => {
  // A build for browser tests on another port (WARPCORE_E2E_PORT, e2e/support/ports.ts) runs its artifacts on that
  // run's host, one port up. Without this the app guesses 5192 on loopback (src/artifacts/origin.ts), which is right
  // for `pnpm dev` and the default 5191. Only a build: the unit tests and the dev server never see it.
  const e2ePort = process.env.WARPCORE_E2E_PORT;
  if (command === "build" && e2ePort && !process.env.VITE_ARTIFACT_ORIGIN) {
    process.env.VITE_ARTIFACT_ORIGIN = `http://127.0.0.1:${Number(e2ePort) + 1}`;
  }

  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5190,
      // Local dev: the API runs on 8787 with WARPCORE_DEV_NO_AUTH=1.
      proxy: { "/api": { target: "http://127.0.0.1:8787", ws: true } },
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test-setup.ts"],
      // Unicron installs from a release tarball, so its store path holds "%2F". Node's loader
      // rejects that; letting Vite load the package itself avoids the loader entirely.
      server: { deps: { inline: [/@unicron\//] } },
    },
  };
});
