import { and, asc, count, eq } from "drizzle-orm";
import type { Db } from "../client";
import { credentials } from "../schema";

export async function getCredentialById(db: Db, id: string) {
  return await db.select().from(credentials).where(eq(credentials.id, id)).get();
}

export async function listCredentialsForUser(db: Db, userId: string) {
  return await db
    .select()
    .from(credentials)
    .where(eq(credentials.userId, userId))
    .orderBy(asc(credentials.createdAt), asc(credentials.id))
    .all();
}

export async function renameCredential(
  db: Db,
  userId: string,
  id: string,
  nickname: string | null,
) {
  return await db
    .update(credentials)
    .set({ nickname })
    .where(and(eq(credentials.id, id), eq(credentials.userId, userId)))
    .returning()
    .get();
}

export type DeleteCredentialResult = "deleted" | "not_found" | "last_passkey";

/**
 * Delete one of the user's passkeys, never the last one: a passkey-only
 * account with none left can't be signed into again. Count and delete share a
 * transaction so two concurrent deletes can't remove the final pair.
 */
export async function deleteCredential(
  db: Db,
  userId: string,
  id: string,
): Promise<DeleteCredentialResult> {
  return db.transaction(async (tx) => {
    const mine = and(eq(credentials.id, id), eq(credentials.userId, userId));
    if (!(await tx.select({ id: credentials.id }).from(credentials).where(mine).get()))
      return "not_found";
    const [row] = await tx
      .select({ n: count() })
      .from(credentials)
      .where(eq(credentials.userId, userId))
      .all();
    if ((row?.n ?? 0) <= 1) return "last_passkey";
    await tx.delete(credentials).where(mine).run();
    return "deleted";
  });
}
