import { and, desc, eq, getTableColumns, gt, isNull, lte, or, sql } from "drizzle-orm";
import { slugId } from "../../lib/ids";
import type { Db } from "../client";
import { type NewPaste, type Paste, pastes } from "../schema";

export async function createPaste(db: Db, values: Omit<NewPaste, "id">): Promise<Paste> {
  return await db
    .insert(pastes)
    .values({ ...values, id: slugId() })
    .returning()
    .get();
}

export async function getPasteById(db: Db, id: string) {
  return await db.select().from(pastes).where(eq(pastes.id, id)).get();
}

export async function incrementViews(db: Db, id: string) {
  await db
    .update(pastes)
    .set({ views: sql`${pastes.views} + 1` })
    .where(eq(pastes.id, id))
    .run();
}

export async function deletePaste(db: Db, id: string) {
  await db.delete(pastes).where(eq(pastes.id, id)).run();
}

/** A user's live pastes, newest first, without content. */
export async function listPastesByUser(db: Db, userId: string, now = new Date()) {
  const { content: _content, ...summary } = getTableColumns(pastes);
  return await db
    .select(summary)
    .from(pastes)
    .where(and(eq(pastes.userId, userId), or(isNull(pastes.expiresAt), gt(pastes.expiresAt, now))))
    .orderBy(desc(pastes.createdAt), desc(pastes.id))
    .all();
}

export const isExpired = (p: Pick<Paste, "expiresAt">, now = Date.now()) =>
  !!p.expiresAt && p.expiresAt.getTime() <= now;

/** Delete every expired paste; returns how many went. */
export async function sweepExpiredPastes(db: Db, now = new Date()) {
  const gone = await db
    .delete(pastes)
    .where(lte(pastes.expiresAt, now))
    .returning({ id: pastes.id })
    .all();
  return gone.length;
}

/**
 * Burn-after-read: one DELETE ... RETURNING reads and removes the row in a
 * single statement, so of two concurrent opens exactly one gets the content.
 * Returns undefined if it was already gone.
 */
export async function burnPaste(db: Db, id: string) {
  return await db.delete(pastes).where(eq(pastes.id, id)).returning().get();
}
