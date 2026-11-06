import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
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
});
