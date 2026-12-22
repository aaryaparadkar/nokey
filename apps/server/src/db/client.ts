import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import * as schema from "./schema";

export const MIGRATIONS_DIR = join(import.meta.dir, "../../drizzle");

/**
 * Open a libSQL database: `libsql://…` (Turso, needs an auth token),
 * `file:./path.db` (local SQLite file) or `:memory:` (tests).
 */
export function createDb(url: string, authToken?: string) {
  if (url.startsWith("file:")) {
    mkdirSync(dirname(url.slice("file:".length)), { recursive: true });
  }
  const client = createClient({ url, authToken });
  return drizzle({ client, schema });
}

export type Db = ReturnType<typeof createDb>;

export async function runMigrations(db: Db) {
  // Cascading deletes (account deletion) rely on this; SQLite has it off by default.
  await db.run("PRAGMA foreign_keys = ON");
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
}
