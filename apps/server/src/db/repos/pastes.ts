import { desc, eq, getTableColumns, sql } from "drizzle-orm";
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

/** A user's pastes, newest first, without content. */
export function listPastesByUser(db: Db, userId: string) {
  const { content: _content, ...summary } = getTableColumns(pastes);
  return db
    .select(summary)
    .from(pastes)
    .where(eq(pastes.userId, userId))
    .orderBy(desc(pastes.createdAt), desc(pastes.id))
    .all();
}
