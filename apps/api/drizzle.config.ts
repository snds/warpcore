import { defineConfig } from "drizzle-kit";

/** `pnpm --filter @warpcore/api db:generate` writes a migration from a schema change; no database needed. */
export default defineConfig({
  dialect: "postgresql",
  schema: ["./src/db/schema.ts", "./src/monitor/schema.ts"],
  out: "./drizzle",
});
