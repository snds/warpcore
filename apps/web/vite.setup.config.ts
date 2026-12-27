import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { renameSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { defineConfig } from "vite";

const out = fileURLToPath(new URL("../desktop/ui", import.meta.url));

/** The desktop app opens index.html, so the built page takes that name. */
function asIndex(): Plugin {
  return { name: "setup-as-index", apply: "build", closeBundle: () => renameSync(`${out}/setup.html`, `${out}/index.html`) };
}

/**
 * The desktop app's setup window: its own build, shipped inside the app (apps/desktop/ui) and never served.
 * Kept out of the web app's build so the web app doesn't carry it, and so the page that may call the
 * computer (host.ts) is never one that came from a server.
 */
export default defineConfig({
  plugins: [react(), tailwindcss(), asIndex()],
  publicDir: false,
  server: { port: 5195 },
  build: { outDir: out, emptyOutDir: true, rollupOptions: { input: fileURLToPath(new URL("setup.html", import.meta.url)) } },
});
