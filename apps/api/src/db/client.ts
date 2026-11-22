import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import postgres from "postgres";

/** Any Drizzle Postgres database: postgres.js in production, PGlite in tests. */
export type Db = PgDatabase<PgQueryResultHKT>;

/**
 * Connects and brings the schema up to date. A failed migration stops the API from starting.
 *
 * `pglite:<folder>` keeps the database in that folder instead, for running the app on a computer with no Postgres
 * (local design checks). The server always uses a `postgres://` address.
 */
export async function connect(url: string, migrationsFolder: string): Promise<Db> {
  if (url.startsWith("pglite:")) {
    const [{ PGlite }, { drizzle: local }, { migrate: migrateLocal }] = await Promise.all([
      import("@electric-sql/pglite"),
      import("drizzle-orm/pglite"),
      import("drizzle-orm/pglite/migrator"),
    ]);
    const db = local(new PGlite(url.slice("pglite:".length)));
    await migrateLocal(db, { migrationsFolder });
    return db as unknown as Db;
  }
  const db = drizzle(postgres(url));
  await migrate(db, { migrationsFolder });
  return db;
}
