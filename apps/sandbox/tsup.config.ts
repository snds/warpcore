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
});
