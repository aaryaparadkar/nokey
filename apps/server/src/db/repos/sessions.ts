import { and, desc, eq, gt, lt, ne } from "drizzle-orm";
import { randomId } from "../../lib/ids";
import type { Db } from "../client";
import { type Session, sessions, users } from "../schema";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Extend a session when it is used and has less than this much life left. */
const RENEW_THRESHOLD_MS = SESSION_TTL_MS / 2;
/** Refresh lastSeenAt at most this often. */
const LAST_SEEN_RESOLUTION_MS = 5 * 60 * 1000;

/**
 * Only a SHA-256 hash of the token is stored, so a leaked database can't be
 * replayed as cookies.
 */
export const hashToken = (token: string) =>
  new Bun.CryptoHasher("sha256").update(token).digest("base64url");

export async function createSession(
  db: Db,
  userId: string,
  {
    userAgent = null,
    via = "passkey",
    now = Date.now(),
  }: { userAgent?: string | null; via?: Session["via"]; now?: number } = {},
) {
  const token = randomId(32);
  const session = await db
    .insert(sessions)
    .values({
      id: hashToken(token),
      userId,
      userAgent: userAgent?.slice(0, 256) ?? null,
      via,
      lastSeenAt: new Date(now),
      expiresAt: new Date(now + SESSION_TTL_MS),
    })
    .returning()
    .get();
  return { token, session };
}

/** Look up a live session by token; slides the expiry forward when past half-life. */
export async function validateSession(db: Db, token: string, { now = Date.now() } = {}) {
  const row = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.id, hashToken(token)), gt(sessions.expiresAt, new Date(now))))
    .get();
  if (!row) return undefined;

  const renewed = row.session.expiresAt.getTime() - now < RENEW_THRESHOLD_MS;
  const stale = now - (row.session.lastSeenAt?.getTime() ?? 0) > LAST_SEEN_RESOLUTION_MS;
  if (renewed || stale) {
    if (renewed) row.session.expiresAt = new Date(now + SESSION_TTL_MS);
    row.session.lastSeenAt = new Date(now);
    await db
      .update(sessions)
      .set({ expiresAt: row.session.expiresAt, lastSeenAt: row.session.lastSeenAt })
      .where(eq(sessions.id, row.session.id))
      .run();
  }
  return { ...row, renewed };
}

export async function revokeSession(db: Db, token: string) {
  await db
    .delete(sessions)
    .where(eq(sessions.id, hashToken(token)))
    .run();
}

export async function sweepExpiredSessions(db: Db, { now = Date.now() } = {}) {
  return (
    await db
      .delete(sessions)
      .where(lt(sessions.expiresAt, new Date(now)))
      .returning()
      .all()
  ).length;
}

export async function listSessionsForUser(db: Db, userId: string, { now = Date.now() } = {}) {
  return await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date(now))))
    .orderBy(desc(sessions.lastSeenAt), desc(sessions.createdAt))
    .all();
}

/** Revoke one of the user's sessions by its (hashed) id. False if it isn't theirs. */
export async function revokeSessionById(db: Db, userId: string, id: string) {
  return !!(await db
    .delete(sessions)
    .where(and(eq(sessions.id, id), eq(sessions.userId, userId)))
    .returning({ id: sessions.id })
    .get());
}

/** Sign out everywhere else. Returns how many sessions ended. */
export async function revokeOtherSessions(db: Db, userId: string, keepId: string) {
  return (
    await db
      .delete(sessions)
      .where(and(eq(sessions.userId, userId), ne(sessions.id, keepId)))
      .returning({ id: sessions.id })
      .all()
  ).length;
}
