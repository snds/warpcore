import { defineConfig } from "tsup";

// Everything bundled, so the image needs no node_modules.
export default defineConfig({
  entry: ["src/server.ts", "src/selftest.ts"],
  format: ["esm"],
  target: "node22",
  outDir: "dist",
  clean: true,
  splitting: false,
  noExternal: [/.*/],
  // node-forge is CommonJS and requires Node's own modules, which an ESM bundle can't do without a real require.
  banner: { js: 'import { createRequire as __wcCreateRequire } from "node:module"; const require = __wcCreateRequire(import.meta.url);' },
});
