import { eq } from "drizzle-orm";
import { randomId } from "../../lib/ids";
import type { Db } from "../client";
import { users } from "../schema";

export async function createUser(db: Db, { handle }: { handle?: string | null } = {}) {
  return await db
    .insert(users)
    .values({ id: randomId(), handle: handle ?? null })
    .returning()
    .get();
}

export async function getUserById(db: Db, id: string) {
  return await db.select().from(users).where(eq(users.id, id)).get();
}
