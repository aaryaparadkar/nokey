import { beforeEach, describe, expect, test } from "bun:test";
import type { CreateApiTokenResponse, PasteResponse } from "@nokey/shared";
import { createTestApp } from "../test/app";
import { signUp } from "../test/helpers";

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeEach(async () => {
  t = await createTestApp();
});

/** A plain client with only the bearer token: no cookies, no Origin, like curl. */
const bearer = (token: string) => (method: string, path: string, body?: unknown) =>
  t.app.request(path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined && { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function newToken(name = "laptop") {
  const res = await t.req("POST", "/api/me/tokens", { body: { name } });
  expect(res.status).toBe(201);
  expect(res.headers.get("cache-control")).toBe("no-store");
  return (await res.json()) as CreateApiTokenResponse;
}

describe("API tokens", () => {
  test("create, list (without the secret) and revoke", async () => {
    await signUp(t.req);
    const { token, info } = await newToken();
    expect(token).toMatch(/^nk_[A-Za-z0-9_-]{43}$/);
    expect(info.prefix).toBe(token.slice(0, 7));
    const list = (await (await t.req("GET", "/api/me/tokens")).json()) as { tokens: unknown[] };
    expect(list.tokens).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(token);
    expect((await t.req("DELETE", `/api/me/tokens/${info.id}`)).status).toBe(200);
    expect((await bearer(token)("GET", "/api/me")).status).toBe(401);
  });

  test("a token creates, lists, reads and deletes pastes without cookies", async () => {
    await signUp(t.req);
    const { token } = await newToken();
    const api = bearer(token);
    const created = await api("POST", "/api/pastes", {
      content: "from cli",
      visibility: "private",
    });
    expect(created.status).toBe(201);
    const p = (await created.json()) as PasteResponse;
    expect(p.isOwner).toBe(true);
    expect(
      ((await (await api("GET", "/api/me/pastes")).json()) as { pastes: unknown[] }).pastes,
    ).toHaveLength(1);
    expect(await (await api("GET", `/raw/${p.id}`)).text()).toBe("from cli");
    expect((await api("GET", "/api/me")).status).toBe(200);
    expect((await api("DELETE", `/api/pastes/${p.id}`)).status).toBe(200);
  });

  test("a token can't manage the account", async () => {
    await signUp(t.req);
    const { token } = await newToken();
    const api = bearer(token);
    for (const [m, path] of [
      ["GET", "/api/me/tokens"],
      ["POST", "/api/me/tokens"],
      ["GET", "/api/me/passkeys"],
      ["POST", "/api/me/recovery-codes"],
      ["GET", "/api/me/sessions"],
      ["DELETE", "/api/me"],
      ["POST", "/api/auth/logout"],
    ] as const) {
      expect([m, path, (await api(m, path, m === "GET" ? undefined : {})).status]).toEqual([
        m,
        path,
        403,
      ]);
    }
  });

  test("bad tokens get 401, and creating tokens needs a session", async () => {
    expect((await bearer("nk_nope")("GET", "/api/me")).status).toBe(401);
    expect((await bearer(`nk_${"A".repeat(43)}`)("GET", "/api/pastes/xxxxxxxxxx")).status).toBe(
      401,
    );
    expect((await t.req("POST", "/api/me/tokens", { body: { name: "x" } })).status).toBe(401);
  });

  test("deleting the account revokes its tokens", async () => {
    await signUp(t.req);
    const { token } = await newToken();
    const del = await t.req("DELETE", "/api/me", { body: { confirm: true } });
    expect(del.status).toBe(200);
    expect((await bearer(token)("GET", "/api/me")).status).toBe(401);
  });
});
