import { defineConfig } from "tsup";

// The server inside the desktop app: one file with everything in it, as the app ships no node_modules. The one
// exception is PGlite, copied beside it by apps/desktop/scripts/bundle-server.mjs with its database files.
export default defineConfig({
  entry: ["src/server.ts"],
  format: ["esm"],
  target: "node22",
  outDir: "dist-desktop",
  clean: true,
  splitting: false,
  noExternal: [/^(?!@electric-sql\/pglite$)/],
  external: ["@electric-sql/pglite"],
  // Some packages inside are CommonJS and still call `require` for Node's own modules.
  banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' },
});
