import { beforeEach, describe, expect, test } from "bun:test";
import { MAX_PASTE_BYTES, type PasteResponse, type Visibility } from "@nokey/shared";
import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/server";
import { createTestApp } from "../test/app";
import { SoftAuthenticator } from "../test/soft-authenticator";

type Client = ReturnType<typeof createTestApp>;

let t: Client;
beforeEach(() => {
  t = createTestApp();
});

/** A second cookie jar on the same app/DB: another browser. */
function otherBrowser(): Client["req"] {
  const jar = new Map<string, string>();
  return async (method, path, opts = {}) => {
    const headers = { ...opts.headers };
    if (jar.size) headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await t.app.request(path, {
      method,
      headers: {
        ...(opts.body !== undefined && { "Content-Type": "application/json" }),
        ...(method !== "GET" && { Origin: "http://localhost:5173" }),
        ...headers,
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair = ""] = c.split(";");
      const [name = "", ...v] = pair.split("=");
      jar.set(name, v.join("="));
    }
    return res;
  };
}

async function signUp(req: Client["req"], handle: string) {
  const res = await req("POST", "/api/auth/register/options", { body: { handle } });
  const options = (await res.json()) as PublicKeyCredentialCreationOptionsJSON;
  const v = await req("POST", "/api/auth/register/verify", {
    body: { handle, response: await new SoftAuthenticator().create(options) },
  });
  expect(v.status).toBe(201);
}

async function create(req: Client["req"], visibility: Visibility, content = "hello") {
  const res = await req("POST", "/api/pastes", { body: { content, visibility } });
  expect(res.status).toBe(201);
  return (await res.json()) as PasteResponse;
}

describe("POST /api/pastes", () => {
  test("anonymous public/unlisted works with defaults", async () => {
    const res = await t.req("POST", "/api/pastes", { body: { content: "x" } });
    expect(res.status).toBe(201);
    const p = (await res.json()) as PasteResponse;
    expect(p.id).toMatch(/^[A-Za-z0-9_-]{10}$/);
    expect(p.visibility).toBe("unlisted");
    expect(p.language).toBe("plaintext");
    expect(p.isOwner).toBe(false);
  });

  test("anonymous private is refused", async () => {
    const res = await t.req("POST", "/api/pastes", {
      body: { content: "x", visibility: "private" },
    });
    expect(res.status).toBe(401);
  });

  test("validation: empty, bad visibility, bad language", async () => {
    for (const body of [
      { content: "" },
      { content: "x", visibility: "secret" },
      { content: "x", language: "<script>" },
    ]) {
      expect((await t.req("POST", "/api/pastes", { body })).status).toBe(400);
    }
  });

  test("512 KB limit counts UTF-8 bytes", async () => {
    const ok = "a".repeat(MAX_PASTE_BYTES);
    expect((await t.req("POST", "/api/pastes", { body: { content: ok } })).status).toBe(201);
    // 3-byte chars: under the limit in string length, over it in bytes
    const tooBig = "€".repeat(MAX_PASTE_BYTES / 3 + 1);
    expect((await t.req("POST", "/api/pastes", { body: { content: tooBig } })).status).toBe(400);
  });

  test("oversized body is cut off with 413", async () => {
    const huge = "a".repeat(MAX_PASTE_BYTES * 3);
    const res = await t.req("POST", "/api/pastes", { body: { content: huge } });
    expect(res.status).toBe(413);
  });

  test("cross-origin create is blocked", async () => {
    const res = await t.req("POST", "/api/pastes", {
      body: { content: "x" },
      headers: { Origin: "https://evil.example" },
    });
    expect(res.status).toBe(403);
  });
});

/**
 * Permissions matrix. Viewers: owner, another signed-in user, anonymous.
 * Read: public/unlisted readable by all, private only by owner (404 otherwise).
 * Delete: owner only; others 403 (or 404 if they can't see it), anonymous 401.
 */
describe("permissions matrix", () => {
  const read = { owner: 200, other: 200, anon: 200 };
  const matrix: Record<Visibility, { read: typeof read; del: typeof read }> = {
    public: { read, del: { owner: 200, other: 403, anon: 401 } },
    unlisted: { read, del: { owner: 200, other: 403, anon: 401 } },
    private: {
      read: { owner: 200, other: 404, anon: 404 },
      del: { owner: 200, other: 404, anon: 401 },
    },
  };

  for (const [visibility, expected] of Object.entries(matrix) as [
    Visibility,
    (typeof matrix)[Visibility],
  ][]) {
    test(`${visibility}`, async () => {
      await signUp(t.req, "owner");
      const other = otherBrowser();
      await signUp(other, "other");
      const anon = otherBrowser();
      const viewers = { owner: t.req, other, anon };

      const p = await create(t.req, visibility, "secret stuff");
      for (const [who, req] of Object.entries(viewers) as [keyof typeof read, Client["req"]][]) {
        const res = await req("GET", `/api/pastes/${p.id}`);
        expect([who, res.status]).toEqual([who, expected.read[who]]);
        if (res.status === 200) {
          const body = (await res.json()) as PasteResponse;
          expect(body.isOwner).toBe(who === "owner");
        }
        const rawRes = await req("GET", `/raw/${p.id}`);
        expect([who, "raw", rawRes.status]).toEqual([who, "raw", expected.read[who]]);
      }
      // non-owners first, so the paste still exists for them
      for (const who of ["anon", "other", "owner"] as const) {
        const res = await viewers[who]("DELETE", `/api/pastes/${p.id}`);
        expect([who, res.status]).toEqual([who, expected.del[who]]);
      }
      expect((await t.req("GET", `/api/pastes/${p.id}`)).status).toBe(404);
    });
  }

  test("anonymous pastes can't be deleted by anyone", async () => {
    const anon = otherBrowser();
    const p = await create(anon, "public");
    await signUp(t.req, "someone");
    expect((await t.req("DELETE", `/api/pastes/${p.id}`)).status).toBe(403);
    expect((await anon("DELETE", `/api/pastes/${p.id}`)).status).toBe(401);
  });

  test("unknown id is 404", async () => {
    expect((await t.req("GET", "/api/pastes/AAAAAAAAAA")).status).toBe(404);
    expect((await t.req("GET", "/raw/AAAAAAAAAA")).status).toBe(404);
  });
});

describe("GET /raw/:id", () => {
  test("serves text/plain that can't be rendered as HTML", async () => {
    const p = await create(t.req, "public", "<script>alert(1)</script>");
    const res = await t.req("GET", `/raw/${p.id}`);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(await res.text()).toBe("<script>alert(1)</script>");
  });
});

describe("views", () => {
  test("each read counts", async () => {
    const p = await create(t.req, "public");
    await t.req("GET", `/api/pastes/${p.id}`);
    await t.req("GET", `/raw/${p.id}`);
    const res = await t.req("GET", `/api/pastes/${p.id}`);
    expect(((await res.json()) as PasteResponse).views).toBe(3);
  });
});

describe("GET /api/me/pastes", () => {
  test("requires sign-in", async () => {
    expect((await t.req("GET", "/api/me/pastes")).status).toBe(401);
  });

  test("lists only my pastes, without content", async () => {
    await signUp(t.req, "me");
    const a = await create(t.req, "public");
    const b = await create(t.req, "private");
    const other = otherBrowser();
    await signUp(other, "other");
    await create(other, "public");
    await create(otherBrowser(), "public");

    const res = await t.req("GET", "/api/me/pastes");
    expect(res.status).toBe(200);
    const { pastes } = (await res.json()) as { pastes: Record<string, unknown>[] };
    expect(pastes.map((p) => p.id).sort()).toEqual([a.id, b.id].sort());
    expect(pastes[0]).not.toHaveProperty("content");
    expect(pastes[0]).not.toHaveProperty("userId");
  });
});
