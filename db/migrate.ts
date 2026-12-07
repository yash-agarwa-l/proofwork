import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { loadEnv } from "./env";
import { createPgliteDb, MIGRATIONS } from "./client";

async function main() {
  loadEnv();
  const url = process.env.DATABASE_URL;
  if (url) {
    const pool = new Pool({ connectionString: url, max: 1 });
    await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS });
    await pool.end();
  } else if (process.env.VERCEL) {
    throw new Error("DATABASE_URL is required in production.");
  } else {
    const { close } = await createPgliteDb(".pglite");
    await close();
  }
  console.log(`Migrated ${url ? "Postgres" : "the local PGlite database"}.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
