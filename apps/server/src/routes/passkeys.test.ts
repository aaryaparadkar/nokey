import { beforeEach, describe, expect, test } from "bun:test";
import type { Passkey, PasskeyResponse, PasskeysResponse } from "@nokey/shared";
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/server";
import { listCredentialsForUser } from "../db/repos/credentials";
import { createTestApp, TEST_ORIGIN } from "../test/app";
import { SoftAuthenticator } from "../test/soft-authenticator";
import { ADD_PASSKEY_COOKIE } from "./passkeys";

type Client = Awaited<ReturnType<typeof createTestApp>>;
let t: Client;
beforeEach(async () => {
  t = await createTestApp();
});

/** A second browser on the same app and DB. */
function browser(): Client["req"] {
  const jar = new Map<string, string>();
  return async (method, path, { body, headers = {} } = {}) => {
    const res = await t.app.request(path, {
      method,
      headers: {
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(method !== "GET" && { Origin: TEST_ORIGIN }),
        ...(jar.size && { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair = "", ...attrs] = c.split(";");
      const [name = "", ...v] = pair.split("=");
      if (attrs.some((a) => /max-age=0/i.test(a.trim()))) jar.delete(name);
      else jar.set(name, v.join("="));
    }
    return res;
  };
}

async function signUp(req: Client["req"] = t.req, handle = "alice") {
  const authn = new SoftAuthenticator();
  const res = await req("POST", "/api/auth/register/options", { body: { handle } });
  const options = (await res.json()) as PublicKeyCredentialCreationOptionsJSON;
  const v = await req("POST", "/api/auth/register/verify", {
    body: { handle, response: await authn.create(options) },
  });
  expect(v.status).toBe(201);
  const { user } = (await v.json()) as { user: { id: string } };
  return { authn, user };
}

async function addOptions(req: Client["req"] = t.req) {
  const res = await req("POST", "/api/me/passkeys/options");
  expect(res.status).toBe(200);
  return (await res.json()) as PublicKeyCredentialCreationOptionsJSON;
}

async function addPasskey(req: Client["req"] = t.req, nickname?: string) {
  const authn = new SoftAuthenticator();
  const options = await addOptions(req);
  const res = await req("POST", "/api/me/passkeys/verify", {
    body: { response: await authn.create(options), nickname },
  });
  return { authn, res };
}

const list = async (req: Client["req"] = t.req) =>
  ((await (await req("GET", "/api/me/passkeys")).json()) as PasskeysResponse).passkeys;

describe("auth required", () => {
  test("every route is 401 signed out", async () => {
    for (const [method, path] of [
      ["GET", "/api/me/passkeys"],
      ["POST", "/api/me/passkeys/options"],
      ["POST", "/api/me/passkeys/verify"],
      ["PATCH", "/api/me/passkeys/x"],
      ["DELETE", "/api/me/passkeys/x"],
    ] as const) {
      const res = await t.req(method, path, {
        body: method === "PATCH" ? { nickname: "x" } : undefined,
      });
      expect([method, path, res.status]).toEqual([method, path, 401]);
    }
  });
});

describe("GET /api/me/passkeys", () => {
  test("lists my passkey without secrets", async () => {
    const { authn } = await signUp();
    const passkeys = await list();
    expect(passkeys).toHaveLength(1);
    const [p] = passkeys as [Passkey];
    expect(p.id).toBe(authn.id);
    expect(p.transports).toEqual(["internal"]);
    expect(p.lastUsedAt).toBeNull();
    expect(p).not.toHaveProperty("publicKey");
    expect(p).not.toHaveProperty("counter");
  });

  test("only my passkeys", async () => {
    await signUp();
    await signUp(browser(), "bob");
    expect(await list()).toHaveLength(1);
  });
});

describe("adding a passkey", () => {
  test("options reuse my user handle and exclude my existing passkeys", async () => {
    const { authn, user } = await signUp();
    const options = await addOptions();
    expect(options.user.id).toBe(user.id);
    expect(options.excludeCredentials?.map((c) => c.id)).toEqual([authn.id]);
    expect(options.authenticatorSelection?.residentKey).toBe("required");
  });

  test("full ceremony adds a second passkey that signs in to the same account", async () => {
    const { user } = await signUp();
    const { authn, res } = await addPasskey(t.req, "Work laptop");
    expect(res.status).toBe(201);
    const { passkey } = (await res.json()) as PasskeyResponse;
    expect(passkey.nickname).toBe("Work laptop");
    expect(await list()).toHaveLength(2);

    const other = browser();
    const opts = (await (
      await other("POST", "/api/auth/login/options")
    ).json()) as PublicKeyCredentialRequestOptionsJSON;
    const login = await other("POST", "/api/auth/login/verify", {
      body: { response: await authn.get(opts) },
    });
    expect(login.status).toBe(200);
    expect(((await login.json()) as { user: { id: string } }).user.id).toBe(user.id);
  });

  test("the same authenticator can't be added twice", async () => {
    const { authn } = await signUp();
    const options = await addOptions();
    const res = await t.req("POST", "/api/me/passkeys/verify", {
      body: { response: await authn.create(options) },
    });
    expect(res.status).toBe(409);
  });

  test("challenge is single use", async () => {
    await signUp();
    const authn = new SoftAuthenticator();
    const options = await addOptions();
    const cookie = t.jar.get(ADD_PASSKEY_COOKIE);
    const response = await authn.create(options);
    expect((await t.req("POST", "/api/me/passkeys/verify", { body: { response } })).status).toBe(
      201,
    );
    const replay = await t.req("POST", "/api/me/passkeys/verify", {
      body: { response: await new SoftAuthenticator().create(options) },
      headers: {
        Cookie: `${[...t.jar].map(([k, v]) => `${k}=${v}`).join("; ")}; ${ADD_PASSKEY_COOKIE}=${cookie}`,
      },
    });
    expect(replay.status).toBe(400);
  });

  test("a sign-up challenge can't attach a passkey to my account", async () => {
    await signUp();
    const res = await t.req("POST", "/api/auth/register/options", { body: {} });
    const options = (await res.json()) as PublicKeyCredentialCreationOptionsJSON;
    const regCookie = t.jar.get("nk_reg");
    const verify = await t.req("POST", "/api/me/passkeys/verify", {
      body: { response: await new SoftAuthenticator().create(options) },
      headers: {
        Cookie: `${[...t.jar].map(([k, v]) => `${k}=${v}`).join("; ")}; ${ADD_PASSKEY_COOKIE}=${regCookie}`,
      },
    });
    expect(verify.status).toBe(400);
    expect(await list()).toHaveLength(1);
  });

  test("another user's challenge is refused", async () => {
    await signUp();
    const bob = browser();
    await signUp(bob, "bob");
    // Bob asks for options; Alice tries to finish with Bob's challenge cookie.
    const bobRes = await bob("POST", "/api/me/passkeys/options");
    const bobOptions = (await bobRes.json()) as PublicKeyCredentialCreationOptionsJSON;
    const bobCookie = bobRes.headers
      .getSetCookie()
      .find((c) => c.startsWith(`${ADD_PASSKEY_COOKIE}=`))
      ?.split(";")[0];
    const res = await t.req("POST", "/api/me/passkeys/verify", {
      body: { response: await new SoftAuthenticator().create(bobOptions) },
      headers: { Cookie: `${[...t.jar].map(([k, v]) => `${k}=${v}`).join("; ")}; ${bobCookie}` },
    });
    expect(res.status).toBe(400);
  });

  test("wrong origin is rejected", async () => {
    await signUp();
    const options = await addOptions();
    const res = await t.req("POST", "/api/me/passkeys/verify", {
      body: {
        response: await new SoftAuthenticator().create(options, { origin: "https://evil.example" }),
      },
    });
    expect(res.status).toBe(400);
    expect(await list()).toHaveLength(1);
  });
});

describe("renaming", () => {
  test("sets and clears a nickname", async () => {
    const { authn } = await signUp();
    const res = await t.req("PATCH", `/api/me/passkeys/${authn.id}`, {
      body: { nickname: "  Phone  " },
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as PasskeyResponse).passkey.nickname).toBe("Phone");
    await t.req("PATCH", `/api/me/passkeys/${authn.id}`, { body: { nickname: null } });
    expect((await list())[0]?.nickname).toBeNull();
  });

  test("validates and stays scoped to my passkeys", async () => {
    const { authn } = await signUp();
    expect(
      (await t.req("PATCH", `/api/me/passkeys/${authn.id}`, { body: { nickname: "x".repeat(65) } }))
        .status,
    ).toBe(400);
    const bob = browser();
    expect(
      (await bob("PATCH", `/api/me/passkeys/${authn.id}`, { body: { nickname: "mine now" } }))
        .status,
    ).toBe(401);
    await signUp(bob, "bob");
    expect(
      (await bob("PATCH", `/api/me/passkeys/${authn.id}`, { body: { nickname: "mine now" } }))
        .status,
    ).toBe(404);
  });
});

describe("deleting", () => {
  test("refuses the last passkey", async () => {
    const { authn } = await signUp();
    const res = await t.req("DELETE", `/api/me/passkeys/${authn.id}`);
    expect(res.status).toBe(409);
    expect(await list()).toHaveLength(1);
  });

  test("deletes one of two; it can no longer sign in", async () => {
    const { authn: first, user } = await signUp();
    await addPasskey();
    expect((await t.req("DELETE", `/api/me/passkeys/${first.id}`)).status).toBe(200);
    expect(await listCredentialsForUser(t.db, user.id)).toHaveLength(1);

    const other = browser();
    const opts = (await (
      await other("POST", "/api/auth/login/options")
    ).json()) as PublicKeyCredentialRequestOptionsJSON;
    const login = await other("POST", "/api/auth/login/verify", {
      body: { response: await first.get(opts) },
    });
    expect(login.status).toBe(401);
  });

  test("can't delete someone else's passkey", async () => {
    const { authn } = await signUp();
    await addPasskey();
    const bob = browser();
    await signUp(bob, "bob");
    expect((await bob("DELETE", `/api/me/passkeys/${authn.id}`)).status).toBe(404);
    expect(await list()).toHaveLength(2);
  });

  test("concurrent deletes of both passkeys leave one", async () => {
    const { authn: a, user } = await signUp();
    const { authn: b } = await addPasskey();
    const results = await Promise.all([
      t.req("DELETE", `/api/me/passkeys/${a.id}`),
      t.req("DELETE", `/api/me/passkeys/${b.id}`),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await listCredentialsForUser(t.db, user.id)).toHaveLength(1);
  });

  test("cross-origin delete is blocked", async () => {
    const { authn } = await signUp();
    await addPasskey();
    const res = await t.req("DELETE", `/api/me/passkeys/${authn.id}`, {
      headers: { Origin: "https://evil.example" },
    });
    expect(res.status).toBe(403);
    expect(await list()).toHaveLength(2);
  });
});
