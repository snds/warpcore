import { defineConfig } from "tsup";

// One ESM file for Node 22. The contracts and monitor packages ship as TypeScript source,
// so they are bundled in; other dependencies stay in node_modules.
export default defineConfig({
  entry: ["src/server.ts", "src/engines/engine-check.ts", "src/engines/question-check.ts", "src/engines/task-check.ts"],
  format: ["esm"],
  target: "node22",
  outDir: "dist",
  clean: true,
  splitting: false,
  noExternal: ["@warpcore/contracts", "@warpcore/monitor"],
  // Only the desktop app's server uses it, from the folder it ships: its database files sit beside its code.
  external: ["@electric-sql/pglite"],
});
