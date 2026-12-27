import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import postgres from "postgres";

/** Any Drizzle Postgres database: postgres.js in production, PGlite in tests. */
export type Db = PgDatabase<PgQueryResultHKT>;

/**
 * Connects and brings the schema up to date. A failed migration stops the API from starting.
 *
 * `pglite:<folder>` keeps the database in that folder instead, for the desktop app's own server and local design
 * checks: a computer with no Postgres. A server always uses a `postgres://` address.
 */
export async function connect(url: string, migrationsFolder: string): Promise<{ db: Db; close: () => Promise<void> }> {
  if (url.startsWith("pglite:")) {
    const [{ PGlite }, { drizzle: local }, { migrate: migrateLocal }] = await Promise.all([
      import("@electric-sql/pglite"),
      import("drizzle-orm/pglite"),
      import("drizzle-orm/pglite/migrator"),
    ]);
    const client = new PGlite(url.slice("pglite:".length));
    const db = local(client);
    await migrateLocal(db, { migrationsFolder });
    return { db: db as unknown as Db, close: () => client.close() };
  }
  const client = postgres(url);
  const db = drizzle(client);
  await migrate(db, { migrationsFolder });
  return { db, close: () => client.end({ timeout: 5 }) };
}
