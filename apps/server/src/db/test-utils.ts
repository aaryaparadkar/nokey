import { createDb, runMigrations } from "./client";

/** Fresh, fully migrated in-memory DB. Call once per test for isolation. */
export async function createTestDb() {
  const db = createDb(":memory:");
  await runMigrations(db);
  return db;
}
