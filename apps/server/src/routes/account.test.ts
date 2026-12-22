import { beforeEach, describe, expect, test } from "bun:test";
import type {
  RecoveryCodesResponse,
  RecoveryCodesStatus,
  SessionInfo,
  SessionsResponse,
} from "@nokey/shared";
import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/server";
import { eq } from "drizzle-orm";
import { normalizeCode } from "../db/repos/recovery-codes";
import { validateSession } from "../db/repos/sessions";
import { apiTokens, credentials, pastes, recoveryCodes, sessions, users } from "../db/schema";
import { createTestApp } from "../test/app";
import { browser, type Req, signUp } from "../test/helpers";

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeEach(async () => {
  t = await createTestApp();
});

const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;
const generate = async (req: Req = t.req) =>
  (await json<RecoveryCodesResponse>(req("POST", "/api/me/recovery-codes"))).codes;
const status = (req: Req = t.req) =>
  json<RecoveryCodesStatus>(req("GET", "/api/me/recovery-codes"));
const recover = (req: Req, code: string) => req("POST", "/api/auth/recover", { body: { code } });
const listSessions = async (req: Req = t.req) =>
  (await json<SessionsResponse>(req("GET", "/api/me/sessions"))).sessions;

describe("recovery codes", () => {
  test("signed-out access is refused", async () => {
    expect((await t.req("GET", "/api/me/recovery-codes")).status).toBe(401);
    expect((await t.req("POST", "/api/me/recovery-codes")).status).toBe(401);
  });

  test("start with none; generating makes 10 unique, well-formed codes", async () => {
    await signUp(t.req);
    expect(await status()).toEqual({ total: 0, remaining: 0, createdAt: null });
    const res = await t.req("POST", "/api/me/recovery-codes");
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const { codes } = (await res.json()) as RecoveryCodesResponse;
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
    const s = await status();
    expect([s.total, s.remaining]).toEqual([10, 10]);
  });

  test("only hashes are stored", async () => {
    const { user } = await signUp(t.req);
    const codes = await generate();
    const rows = t.db.select().from(recoveryCodes).where(eq(recoveryCodes.userId, user.id)).all();
    const stored = JSON.stringify(rows);
    for (const c of codes) {
      expect(stored).not.toContain(c);
      expect(stored).not.toContain(normalizeCode(c));
    }
  });

  test("a code signs you in once, as a recovery session", async () => {
    const { user } = await signUp(t.req);
    const [code = ""] = await generate();
    const lost = browser(t.app);
    const res = await recover(lost, code);
    expect(res.status).toBe(200);
    expect((await json<{ user: { id: string } }>(res)).user.id).toBe(user.id);
    expect((await lost("GET", "/api/me")).status).toBe(200);
    const mine = (await listSessions(lost)).find((s) => s.current);
    expect(mine?.via).toBe("recovery");

    expect((await recover(browser(t.app), code)).status).toBe(401);
    expect((await status()).remaining).toBe(9);
  });

  test("typing is forgiving: case, spaces, look-alikes", async () => {
    await signUp(t.req);
    const [code = ""] = await generate();
    const sloppy = ` ${code.toLowerCase().replace("-", " ").replace(/0/g, "o").replace(/1/g, "l")} `;
    expect((await recover(browser(t.app), sloppy)).status).toBe(200);
  });

  test("wrong, malformed and empty codes fail the same way", async () => {
    await signUp(t.req);
    await generate();
    for (const code of ["AAAAA-AAAAA", "short", "x".repeat(32)]) {
      const res = await recover(browser(t.app), code);
      expect(res.status).toBe(401);
    }
    expect((await recover(browser(t.app), "")).status).toBe(400);
  });

  test("regenerating invalidates the old set", async () => {
    await signUp(t.req);
    const [old = ""] = await generate();
    await generate();
    expect((await recover(browser(t.app), old)).status).toBe(401);
  });

  test("concurrent use of one code: exactly one wins", async () => {
    await signUp(t.req);
    const [code = ""] = await generate();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => recover(browser(t.app), code)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 401, 401, 401, 401]);
  });

  test("codes are per account", async () => {
    await signUp(t.req);
    const [aliceCode = ""] = await generate();
    const bob = browser(t.app);
    const { user: bobUser } = await signUp(bob, "bob");
    await generate(bob);
    const res = await recover(browser(t.app), aliceCode);
    expect((await json<{ user: { id: string } }>(res)).user.id).not.toBe(bobUser.id);
  });

  test("recovery is rate limited with the rest of /api/auth", async () => {
    const limited = await createTestApp({ authRateLimit: { capacity: 3, refillPerMinute: 1 } });
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      statuses.push(
        (await limited.req("POST", "/api/auth/recover", { body: { code: "AAAAA-AAAAA" } })).status,
      );
    }
    expect(statuses).toEqual([401, 401, 401, 429, 429]);
  });
});

describe("sessions", () => {
  test("lists my live sessions, marks the current one, hides other users'", async () => {
    await signUp(t.req);
    const [code = ""] = await generate();
    const phone = browser(t.app, { userAgent: "Phone/1.0" });
    await recover(phone, code);
    await signUp(browser(t.app), "bob");

    const list = await listSessions();
    expect(list).toHaveLength(2);
    expect(list.filter((s) => s.current)).toHaveLength(1);
    const other = list.find((s) => !s.current) as SessionInfo;
    expect(other.userAgent).toBe("Phone/1.0");
    expect(other.via).toBe("recovery");
    expect(other.lastSeenAt).not.toBeNull();
  });

  test("revoke one: that browser is signed out", async () => {
    await signUp(t.req);
    const [code = ""] = await generate();
    const phone = browser(t.app);
    await recover(phone, code);
    const other = (await listSessions()).find((s) => !s.current) as SessionInfo;
    expect((await t.req("DELETE", `/api/me/sessions/${encodeURIComponent(other.id)}`)).status).toBe(
      200,
    );
    expect((await phone("GET", "/api/me")).status).toBe(401);
    expect((await t.req("GET", "/api/me")).status).toBe(200);
  });

  test("revoking the current session signs me out and clears the cookie", async () => {
    await signUp(t.req);
    const current = (await listSessions()).find((s) => s.current) as SessionInfo;
    const res = await t.req("DELETE", `/api/me/sessions/${encodeURIComponent(current.id)}`);
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().join()).toMatch(/nk_session=;.*Max-Age=0/i);
    expect((await t.req("GET", "/api/me")).status).toBe(401);
  });

  test("can't revoke someone else's session", async () => {
    await signUp(t.req);
    const bob = browser(t.app);
    await signUp(bob, "bob");
    const bobSession = (await listSessions(bob))[0] as SessionInfo;
    expect(
      (await t.req("DELETE", `/api/me/sessions/${encodeURIComponent(bobSession.id)}`)).status,
    ).toBe(404);
    expect((await bob("GET", "/api/me")).status).toBe(200);
  });

  test("sign out everywhere else", async () => {
    const { user } = await signUp(t.req);
    const codes = await generate();
    const others = [browser(t.app), browser(t.app)];
    for (const [i, b] of others.entries()) await recover(b, codes[i] ?? "");
    const bob = browser(t.app);
    await signUp(bob, "bob");

    const res = await json<{ revoked: number }>(t.req("POST", "/api/me/sessions/revoke-others"));
    expect(res.revoked).toBe(2);
    for (const b of others) expect((await b("GET", "/api/me")).status).toBe(401);
    expect((await t.req("GET", "/api/me")).status).toBe(200);
    expect((await bob("GET", "/api/me")).status).toBe(200);
    expect(
      await t.db.select().from(sessions).where(eq(sessions.userId, user.id)).all(),
    ).toHaveLength(1);
  });

  test("session ids from the API can't be used as cookies", async () => {
    await signUp(t.req);
    const current = (await listSessions()).find((s) => s.current) as SessionInfo;
    // The id is SHA-256 of the token; presenting it as a token must not validate.
    expect(await validateSession(t.db, current.id)).toBeUndefined();
  });
});

describe("DELETE /api/me", () => {
  test("requires sign-in and an explicit confirm", async () => {
    expect((await t.req("DELETE", "/api/me", { body: { confirm: true } })).status).toBe(401);
    await signUp(t.req);
    expect((await t.req("DELETE", "/api/me")).status).toBe(400);
    expect((await t.req("DELETE", "/api/me", { body: { confirm: "yes" } })).status).toBe(400);
    expect((await t.req("GET", "/api/me")).status).toBe(200);
  });

  test("cross-origin delete is blocked", async () => {
    await signUp(t.req);
    const res = await t.req("DELETE", "/api/me", {
      body: { confirm: true },
      headers: { Origin: "https://evil.example" },
    });
    expect(res.status).toBe(403);
    expect((await t.req("GET", "/api/me")).status).toBe(200);
  });

  test("deletes the user and everything they own, signs out every session", async () => {
    const { authn, user } = await signUp(t.req);
    const codes = await generate();
    const phone = browser(t.app);
    await recover(phone, codes[0] ?? "");
    await t.req("POST", "/api/pastes", { body: { content: "mine", visibility: "private" } });
    const anon = await json<{ id: string }>(
      browser(t.app)("POST", "/api/pastes", { body: { content: "not mine" } }),
    );
    const bob = browser(t.app);
    const { user: bobUser } = await signUp(bob, "bob");

    const res = await t.req("DELETE", "/api/me", { body: { confirm: true } });
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().join()).toMatch(/Max-Age=0/i);

    for (const table of [credentials, sessions, recoveryCodes, pastes, apiTokens] as const) {
      expect(await t.db.select().from(table).where(eq(table.userId, user.id)).all()).toHaveLength(
        0,
      );
    }
    expect(await t.db.select().from(users).where(eq(users.id, user.id)).get()).toBeUndefined();
    expect((await t.req("GET", "/api/me")).status).toBe(401);
    expect((await phone("GET", "/api/me")).status).toBe(401);
    expect((await recover(browser(t.app), codes[1] ?? "")).status).toBe(401);

    // The passkey no longer signs in.
    const other = browser(t.app);
    const opts = await json<PublicKeyCredentialRequestOptionsJSON>(
      other("POST", "/api/auth/login/options"),
    );
    const login = await other("POST", "/api/auth/login/verify", {
      body: { response: await authn.get(opts) },
    });
    expect(login.status).toBe(401);

    // Nobody else is touched.
    expect((await bob("GET", "/api/me")).status).toBe(200);
    expect(await t.db.select().from(users).where(eq(users.id, bobUser.id)).get()).toBeDefined();
    expect((await t.req("GET", `/api/pastes/${anon.id}`)).status).toBe(200);
  });
});
