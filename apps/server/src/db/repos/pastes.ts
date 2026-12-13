import { and, desc, eq, getTableColumns, gt, isNull, lte, or, sql } from "drizzle-orm";
import { slugId } from "../../lib/ids";
import type { Db } from "../client";
import { type NewPaste, type Paste, pastes } from "../schema";

export function createPaste(db: Db, values: Omit<NewPaste, "id">): Paste {
  return db
    .insert(pastes)
    .values({ ...values, id: slugId() })
    .returning()
    .get();
}

export function getPasteById(db: Db, id: string) {
  return db.select().from(pastes).where(eq(pastes.id, id)).get();
}

export function incrementViews(db: Db, id: string) {
  db.update(pastes)
    .set({ views: sql`${pastes.views} + 1` })
    .where(eq(pastes.id, id))
    .run();
}

export function deletePaste(db: Db, id: string) {
  db.delete(pastes).where(eq(pastes.id, id)).run();
}

/** A user's live pastes, newest first, without content. */
export function listPastesByUser(db: Db, userId: string, now = new Date()) {
  const { content: _content, ...summary } = getTableColumns(pastes);
  return db
    .select(summary)
    .from(pastes)
    .where(and(eq(pastes.userId, userId), or(isNull(pastes.expiresAt), gt(pastes.expiresAt, now))))
    .orderBy(desc(pastes.createdAt), desc(pastes.id))
    .all();
}

export const isExpired = (p: Pick<Paste, "expiresAt">, now = Date.now()) =>
  !!p.expiresAt && p.expiresAt.getTime() <= now;

/** Delete every expired paste; returns how many went. */
export function sweepExpiredPastes(db: Db, now = new Date()) {
  return db.delete(pastes).where(lte(pastes.expiresAt, now)).returning({ id: pastes.id }).all()
    .length;
}

/**
 * Burn-after-read: read and delete in one transaction, so two concurrent
 * opens can't both see the content. Returns undefined if it was already gone.
 */
export function burnPaste(db: Db, id: string) {
  return db.transaction((tx) => {
    const paste = tx.select().from(pastes).where(eq(pastes.id, id)).get();
    if (!paste) return undefined;
    tx.delete(pastes).where(eq(pastes.id, id)).run();
    return paste;
  });
}
