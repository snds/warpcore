import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import postgres from "postgres";

/** Any Drizzle Postgres database: postgres.js in production, PGlite in tests. */
export type Db = PgDatabase<PgQueryResultHKT>;

/** Connects and brings the schema up to date. A failed migration stops the API from starting. */
export async function connect(url: string, migrationsFolder: string): Promise<Db> {
  const db = drizzle(postgres(url));
  await migrate(db, { migrationsFolder });
  return db;
}
