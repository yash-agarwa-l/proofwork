import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { Pool } from "pg";
import * as schema from "./schema";

/** One type for both drivers. Use the query builder, not driver-specific results. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export const MIGRATIONS = path.join(process.cwd(), "db/migrations");

export async function createPgliteDb(dataDir?: string) {
  const client = new PGlite(dataDir);
  const db = drizzlePglite(client, { schema });
  await migratePglite(db, { migrationsFolder: MIGRATIONS });
  return { db: db as unknown as Db, close: () => client.close() };
}

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const pool = new Pool({ connectionString: url, max: 5 });
    return drizzlePg(pool, { schema }) as unknown as Db;
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL is required in production.");
  const { db } = await createPgliteDb(path.join(process.cwd(), ".pglite"));
  return db;
}

const globalForDb = globalThis as unknown as { proofworkDb?: Promise<Db> };

/** Shared connection. Tests replace it with `setDbForTests`. */
export function getDb(): Promise<Db> {
  globalForDb.proofworkDb ??= connect().catch((e) => {
    globalForDb.proofworkDb = undefined;
    throw e;
  });
  return globalForDb.proofworkDb;
}

export function setDbForTests(db: Db) {
  globalForDb.proofworkDb = Promise.resolve(db);
}

export { schema };
