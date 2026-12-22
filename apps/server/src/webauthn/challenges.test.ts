import { beforeEach, describe, expect, test } from "bun:test";
import type { Db } from "../db/client";
import { createTestDb } from "../db/test-utils";
import {
  CHALLENGE_TTL_MS,
  consumeChallenge,
  createChallenge,
  sweepExpiredChallenges,
} from "./challenges";

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});

describe("challenges", () => {
  test("challenge is 32 random bytes, base64url", async () => {
    const c = await createChallenge(db, "registration");
    expect(Buffer.from(c.challenge, "base64url")).toHaveLength(32);
    expect((await createChallenge(db, "registration")).challenge).not.toBe(c.challenge);
  });

  test("can be consumed once", async () => {
    const c = await createChallenge(db, "authentication");
    expect((await consumeChallenge(db, c.id, "authentication"))?.challenge).toBe(c.challenge);
    expect(await consumeChallenge(db, c.id, "authentication")).toBeUndefined();
  });

  test("rejects wrong kind without consuming it", async () => {
    const c = await createChallenge(db, "registration");
    expect(await consumeChallenge(db, c.id, "authentication")).toBeUndefined();
    expect(await consumeChallenge(db, c.id, "registration")).toBeDefined();
  });

  test("rejects expired challenge and still deletes it", async () => {
    const now = 1_000_000;
    const c = await createChallenge(db, "registration", { now });
    expect(
      await consumeChallenge(db, c.id, "registration", { now: now + CHALLENGE_TTL_MS }),
    ).toBeUndefined();
    expect(await consumeChallenge(db, c.id, "registration", { now })).toBeUndefined();
  });

  test("valid just before expiry", async () => {
    const now = 1_000_000;
    const c = await createChallenge(db, "registration", { now });
    expect(
      await consumeChallenge(db, c.id, "registration", { now: now + CHALLENGE_TTL_MS - 1 }),
    ).toBeDefined();
  });

  test("stores optional userId", async () => {
    const c = await createChallenge(db, "registration", { userId: "u1" });
    expect((await consumeChallenge(db, c.id, "registration"))?.userId).toBe("u1");
  });

  test("sweep removes only expired", async () => {
    const now = 1_000_000;
    await createChallenge(db, "registration", { now: now - CHALLENGE_TTL_MS - 1 });
    const fresh = await createChallenge(db, "registration", { now });
    expect(await sweepExpiredChallenges(db, { now })).toBe(1);
    expect(await consumeChallenge(db, fresh.id, "registration", { now })).toBeDefined();
  });
});
