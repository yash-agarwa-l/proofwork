import { afterAll, beforeAll } from "vitest";
import { createPgliteDb, setDbForTests, type Db } from "@/db/client";

/** Gives the test file its own in-memory database. `getDb()` in app code returns it too. */
export function setupTestDb(): { readonly db: Db } {
  let current: Awaited<ReturnType<typeof createPgliteDb>>;
  beforeAll(async () => {
    current = await createPgliteDb();
    setDbForTests(current.db);
  });
  afterAll(() => current.close());
  return { get db() { return current.db; } };
}
