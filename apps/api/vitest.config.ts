import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // A file's setup runs every migration on a fresh PGlite database. With 21 migrations and the whole suite running
    // at once, that can pass vitest's 10 s default on a laptop, though it takes about a second alone.
    hookTimeout: 30_000,
  },
});
