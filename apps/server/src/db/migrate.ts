import { env } from "../env";
import { createDb, runMigrations } from "./client";

await runMigrations(createDb(env.DATABASE_URL, env.DATABASE_AUTH_TOKEN));
console.log(`Migrated ${env.DATABASE_URL.replace(/\?.*$/, "")}`);
