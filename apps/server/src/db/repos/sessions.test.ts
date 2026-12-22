import { beforeEach, describe, expect, test } from "bun:test";
import type { Db } from "../client";
import { sessions } from "../schema";
import { createTestDb } from "../test-utils";
import {
  createSession,
  hashToken,
  revokeSession,
  SESSION_TTL_MS,
  sweepExpiredSessions,
  validateSession,
} from "./sessions";
import { createUser } from "./users";

let db: Db;
let userId: string;
beforeEach(async () => {
  db = await createTestDb();
  userId = (await createUser(db, { handle: "alice" })).id;
});

describe("sessions", () => {
  test("stores only the token hash", async () => {
    const { token, session } = await createSession(db, userId);
    expect(session.id).toBe(hashToken(token));
    expect(session.id).not.toBe(token);
    expect((await db.select().from(sessions).all()).map((s) => s.id)).not.toContain(token);
  });

  test("validates and returns the user", async () => {
    const { token } = await createSession(db, userId);
    expect((await validateSession(db, token))?.user.handle).toBe("alice");
    expect(await validateSession(db, "wrong")).toBeUndefined();
  });

  test("expired sessions are invalid", async () => {
    const now = 1_000_000;
    const { token } = await createSession(db, userId, { now });
    expect(await validateSession(db, token, { now: now + SESSION_TTL_MS })).toBeUndefined();
  });

  test("slides expiry after half-life, not before", async () => {
    const now = 1_000_000;
    const { token } = await createSession(db, userId, { now });
    expect((await validateSession(db, token, { now: now + 1000 }))?.renewed).toBe(false);
    const later = now + SESSION_TTL_MS * 0.75;
    const v = await validateSession(db, token, { now: later });
    expect(v?.renewed).toBe(true);
    expect(v?.session.expiresAt.getTime()).toBe(later + SESSION_TTL_MS);
    expect(await validateSession(db, token, { now: now + SESSION_TTL_MS + 1 })).toBeDefined();
  });

  test("revoke and sweep", async () => {
    const a = await createSession(db, userId);
    await revokeSession(db, a.token);
    expect(await validateSession(db, a.token)).toBeUndefined();

    await createSession(db, userId, { now: 0 });
    const fresh = await createSession(db, userId);
    expect(await sweepExpiredSessions(db)).toBe(1);
    expect(await validateSession(db, fresh.token)).toBeDefined();
  });
});
