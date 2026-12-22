import { beforeEach, describe, expect, test } from "bun:test";
import type { Db } from "../client";
import { credentials } from "../schema";
import { createTestDb } from "../test-utils";
import { createUser, getUserById } from "./users";

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});

describe("users repo", () => {
  test("creates and reads a user", async () => {
    const user = await createUser(db, { handle: "alice" });
    expect(user.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(user.createdAt).toBeInstanceOf(Date);
    expect(await getUserById(db, user.id)).toEqual(user);
  });

  test("returns undefined for unknown id", async () => {
    expect(await getUserById(db, "missing")).toBeUndefined();
  });

  test("foreign keys are enforced", async () => {
    await expect(
      db
        .insert(credentials)
        .values({
          id: "c1",
          userId: "nope",
          publicKey: Buffer.from([1]),
          deviceType: "singleDevice",
        })
        .run(),
    ).rejects.toThrow();
  });
});
