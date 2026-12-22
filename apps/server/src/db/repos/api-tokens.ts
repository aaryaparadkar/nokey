import { and, desc, eq } from "drizzle-orm";
import { randomId } from "../../lib/ids";
import type { Db } from "../client";
import { apiTokens, users } from "../schema";

export const TOKEN_PREFIX = "nk_";
export const MAX_TOKENS_PER_USER = 20;
/** Don't write lastUsedAt on every request. */
const TOUCH_EVERY_MS = 5 * 60_000;

/** 32 random bytes, so a fast unsalted hash is enough (like session tokens). */
const hashToken = (token: string) =>
  new Bun.CryptoHasher("sha256").update(token).digest("base64url");

export const looksLikeToken = (s: string) => /^nk_[A-Za-z0-9_-]{43}$/.test(s);

/** Returns the plain token: show it once, never again. */
export function createApiToken(db: Db, userId: string, name: string) {
  const token = TOKEN_PREFIX + randomId(32);
  const row = db
    .insert(apiTokens)
    .values({
      id: randomId(),
      userId,
      name,
      tokenHash: hashToken(token),
      prefix: token.slice(0, 7),
    })
    .returning()
    .get();
  return { token, row };
}

export function listApiTokens(db: Db, userId: string) {
  return db
    .select()
    .from(apiTokens)
    .where(eq(apiTokens.userId, userId))
    .orderBy(desc(apiTokens.createdAt))
    .all();
}

export const countApiTokens = (db: Db, userId: string) => listApiTokens(db, userId).length;

export function revokeApiToken(db: Db, userId: string, id: string) {
  return (
    db
      .delete(apiTokens)
      .where(and(eq(apiTokens.id, id), eq(apiTokens.userId, userId)))
      .returning({ id: apiTokens.id })
      .all().length > 0
  );
}

/** The token's owner, or undefined. Bumps lastUsedAt at most every few minutes. */
export function validateApiToken(db: Db, token: string, now = new Date()) {
  if (!looksLikeToken(token)) return undefined;
  const found = db
    .select({ token: apiTokens, user: users })
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .where(eq(apiTokens.tokenHash, hashToken(token)))
    .get();
  if (!found) return undefined;
  const last = found.token.lastUsedAt?.getTime() ?? 0;
  if (now.getTime() - last > TOUCH_EVERY_MS) {
    db.update(apiTokens).set({ lastUsedAt: now }).where(eq(apiTokens.id, found.token.id)).run();
  }
  return found;
}
