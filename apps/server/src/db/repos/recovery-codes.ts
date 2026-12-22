import { and, count, eq, isNull, max } from "drizzle-orm";
import { randomId } from "../../lib/ids";
import type { Db } from "../client";
import { recoveryCodes } from "../schema";

export const RECOVERY_CODE_COUNT = 10;

/** Crockford base32: no I, L, O or U, so codes survive being read aloud or handwritten. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** 10 characters = 50 bits each, shown as XXXXX-XXXXX. */
function generateCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const chars = [...bytes].map((b) => ALPHABET[b & 31]).join("");
  return `${chars.slice(0, 5)}-${chars.slice(5)}`;
}

/** Forgive case, spaces, dashes and the look-alikes Crockford folds together. */
export function normalizeCode(input: string) {
  return input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
}

/** Codes carry 50 random bits, so a fast unsalted hash is enough (like session tokens). */
const hashCode = (code: string) =>
  new Bun.CryptoHasher("sha256").update(normalizeCode(code)).digest("base64url");

/** Replace the user's codes with a fresh set. Returns the plain codes: show once, never again. */
export async function regenerateRecoveryCodes(db: Db, userId: string) {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, generateCode);
  await db.transaction(async (tx) => {
    await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId)).run();
    await tx
      .insert(recoveryCodes)
      .values(codes.map((c) => ({ id: randomId(), userId, codeHash: hashCode(c) })))
      .run();
  });
  return codes;
}

export async function recoveryCodeStatus(db: Db, userId: string) {
  const mine = eq(recoveryCodes.userId, userId);
  const [all] = await db
    .select({ total: count(), createdAt: max(recoveryCodes.createdAt) })
    .from(recoveryCodes)
    .where(mine)
    .all();
  const [unused] = await db
    .select({ n: count() })
    .from(recoveryCodes)
    .where(and(mine, isNull(recoveryCodes.usedAt)))
    .all();
  return {
    total: all?.total ?? 0,
    remaining: unused?.n ?? 0,
    createdAt: all?.createdAt ?? null,
  };
}

/**
 * Spend a code. A single conditional UPDATE marks it used, so two requests
 * racing with the same code can't both succeed. Returns the owner's id.
 */
export async function consumeRecoveryCode(db: Db, code: string, now = new Date()) {
  if (normalizeCode(code).length !== 10) return undefined;
  const row = await db
    .update(recoveryCodes)
    .set({ usedAt: now })
    .where(and(eq(recoveryCodes.codeHash, hashCode(code)), isNull(recoveryCodes.usedAt)))
    .returning({ userId: recoveryCodes.userId })
    .get();
  return row?.userId;
}
