import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { editorLook } from "./editor/look.ts";

/**
 * Names this build, so an open page can tell when the server has another (src/shell/build-watch.ts).
 * The name is a hash of the page and the built files' names, which are hashed from their contents: it
 * changes when the front end does, and only then. A server release that left the front end alone asks nobody to
 * reload. The same name goes in two places: the page, as a meta tag, and `build.json` beside it.
 * Not a `define`: a name inside the bundle would change the bundle it names.
 */
function buildStamp(): Plugin {
  return {
    name: "warpcore-build-stamp",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      const page = bundle["index.html"];
      if (!page || page.type !== "asset") this.error("build stamp: the build has no index.html to name");
      const names = Object.keys(bundle).filter((name) => name !== "index.html").sort();
      const html = String(page.source);
      if (!html.includes("</head>")) this.error("build stamp: index.html has no </head>");
      // The page too, as it stands before the name goes in: a change to it alone is still a new front end.
      const build = createHash("sha256").update(names.join("\n")).update("\n").update(html).digest("hex").slice(0, 16);
      page.source = html.replace("</head>", `  <meta name="warpcore-build" content="${build}">\n  </head>`);
      this.emitFile({ type: "asset", fileName: "build.json", source: `${JSON.stringify({ build })}\n` });
      // Every file of this build, for a device that keeps the whole app (src/offline/catch-up.ts). Named by the
      // build, so a page only ever finds its own list.
      this.emitFile({ type: "asset", fileName: `assets/files-${build}.json`, source: JSON.stringify(names.filter((name) => name.startsWith("assets/")).map((name) => `/${name}`)) });
    },
  };
}

export default defineConfig(({ command }) => {
  // A build for browser tests on another port (WARPCORE_E2E_PORT, e2e/support/ports.ts) runs its artifacts on that
  // run's host, one port up. Without this the app guesses 5192 on loopback (src/artifacts/origin.ts), which is right
  // for `pnpm dev` and the default 5191. Only a build: the unit tests and the dev server never see it.
  const e2ePort = process.env.WARPCORE_E2E_PORT;
  if (command === "build" && e2ePort && !process.env.VITE_ARTIFACT_ORIGIN) {
    process.env.VITE_ARTIFACT_ORIGIN = `http://127.0.0.1:${Number(e2ePort) + 1}`;
  }

  return {
    plugins: [react(), tailwindcss(), editorLook(), buildStamp()],
    build: {
      rolldownOptions: {
        output: {
          // What every page needs first, in two files instead of 60-odd: on a slow phone each round of small files
          // costs a trip to the server, so first paint grew with their number (#199 added six, and about 100 ms).
          // Libraries apart from the app, so a release that only changes the app leaves theirs in the cache.
          codeSplitting: {
            groups: [
              { name: "libraries", tags: ["$initial"], test: /node_modules/, priority: 2 },
              { name: "app", tags: ["$initial"], priority: 1 },
            ],
          },
        },
      },
    },
    server: {
      port: 5190,
      // Local dev: the API runs on 8787 with WARPCORE_DEV_NO_AUTH=1.
      proxy: { "/api": { target: "http://127.0.0.1:8787", ws: true } },
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test-setup.ts"],
      // Longer than one wait may take (asyncUtilTimeout, src/test-setup.ts), so a failure names what was missing.
      testTimeout: 30_000,
      // Unicron installs from a release tarball, so its store path holds "%2F". Node's loader
      // rejects that; letting Vite load the package itself avoids the loader entirely.
      server: { deps: { inline: [/@unicron\//] } },
    },
  };
});
