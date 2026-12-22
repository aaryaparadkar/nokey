import { expect } from "bun:test";
import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/server";
import { type createTestApp, TEST_ORIGIN } from "./app";
import { SoftAuthenticator } from "./soft-authenticator";

type TestApp = Awaited<ReturnType<typeof createTestApp>>;
export type Req = TestApp["req"];

/** Another browser (own cookie jar) on the same app and DB. */
export function browser(app: TestApp["app"], { userAgent }: { userAgent?: string } = {}): Req {
  const jar = new Map<string, string>();
  return async (method, path, { body, headers = {} } = {}) => {
    const res = await app.request(path, {
      method,
      headers: {
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(method !== "GET" && { Origin: TEST_ORIGIN }),
        ...(jar.size && { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") }),
        ...(userAgent && { "User-Agent": userAgent }),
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

/** Register a new account with a fresh soft authenticator; leaves `req` signed in. */
export async function signUp(req: Req, handle = "alice") {
  const authn = new SoftAuthenticator();
  const res = await req("POST", "/api/auth/register/options", { body: { handle } });
  const options = (await res.json()) as PublicKeyCredentialCreationOptionsJSON;
  const v = await req("POST", "/api/auth/register/verify", {
    body: { handle, response: await authn.create(options) },
  });
  expect(v.status).toBe(201);
  const { user } = (await v.json()) as { user: { id: string; handle: string | null } };
  return { authn, user };
}
