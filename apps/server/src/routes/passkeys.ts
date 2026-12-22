import {
  AddPasskeyVerifyRequest,
  type OkResponse,
  type Passkey,
  type PasskeyResponse,
  type PasskeysResponse,
  RenamePasskeyRequest,
} from "@nokey/shared";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../context";
import {
  deleteCredential,
  listCredentialsForUser,
  renameCredential,
} from "../db/repos/credentials";
import type { Credential } from "../db/schema";
import { validate } from "../lib/validate";
import { requireSession } from "../middleware/session";
import { providerName } from "../webauthn/aaguid";
import { CHALLENGE_TTL_MS, consumeChallenge } from "../webauthn/challenges";
import { beginAddPasskey, finishAddPasskey } from "../webauthn/registration";

export const ADD_PASSKEY_COOKIE = "nk_add_passkey";
const COOKIE_PATH = "/api/me/passkeys";

const toPasskey = (c: Credential): Passkey => ({
  id: c.id,
  nickname: c.nickname,
  provider: providerName(c.aaguid),
  deviceType: c.deviceType,
  backedUp: c.backedUp,
  transports: c.transports ?? [],
  createdAt: c.createdAt.toISOString(),
  lastUsedAt: c.lastUsedAt?.toISOString() ?? null,
});

// biome-ignore lint/style/noNonNullAssertion: every route below runs after requireSession
const me = (c: { get: (k: "user") => AppEnv["Variables"]["user"] }) => c.get("user")!;

export const passkeys = new Hono<AppEnv>()
  .use(requireSession)
  .get("/", async (c) => {
    const rows = await listCredentialsForUser(c.get("deps").db, me(c).id);
    return c.json<PasskeysResponse>({ passkeys: rows.map(toPasskey) });
  })
  .post("/options", async (c) => {
    const { db, rp, secureCookies } = c.get("deps");
    const user = me(c);
    const existing = await listCredentialsForUser(db, user.id);
    const { options, challengeId } = await beginAddPasskey(db, rp, user, existing);
    setCookie(c, ADD_PASSKEY_COOKIE, challengeId, {
      httpOnly: true,
      secure: secureCookies,
      sameSite: "Strict",
      path: COOKIE_PATH,
      maxAge: CHALLENGE_TTL_MS / 1000,
    });
    return c.json(options);
  })
  .post("/verify", validate("json", AddPasskeyVerifyRequest), async (c) => {
    const { db, rp, secureCookies } = c.get("deps");
    const user = me(c);
    const { response, nickname } = c.req.valid("json");

    const challengeId = getCookie(c, ADD_PASSKEY_COOKIE);
    deleteCookie(c, ADD_PASSKEY_COOKIE, { path: COOKIE_PATH, secure: secureCookies });
    const challenge = challengeId
      ? await consumeChallenge(db, challengeId, "registration")
      : undefined;
    // The challenge must have been issued to *this* account: a sign-up challenge
    // (fresh user id) or one from another session can't attach a passkey here.
    if (!challenge || challenge.userId !== user.id) {
      throw new HTTPException(400, { message: "Request expired, please try again" });
    }

    const result = await finishAddPasskey(db, rp, {
      expectedChallenge: challenge.challenge,
      userId: user.id,
      response: response as unknown as RegistrationResponseJSON,
      nickname,
    });
    if (!result.ok) {
      throw new HTTPException(result.reason === "already_registered" ? 409 : 400, {
        message: result.message,
      });
    }
    return c.json<PasskeyResponse>({ passkey: toPasskey(result.credential) }, 201);
  })
  .patch("/:id", validate("json", RenamePasskeyRequest), async (c) => {
    const row = await renameCredential(
      c.get("deps").db,
      me(c).id,
      c.req.param("id"),
      c.req.valid("json").nickname,
    );
    if (!row) throw new HTTPException(404, { message: "Passkey not found" });
    return c.json<PasskeyResponse>({ passkey: toPasskey(row) });
  })
  .delete("/:id", async (c) => {
    const result = await deleteCredential(c.get("deps").db, me(c).id, c.req.param("id"));
    if (result === "not_found") throw new HTTPException(404, { message: "Passkey not found" });
    if (result === "last_passkey") {
      throw new HTTPException(409, {
        message: "You can't delete your only passkey. Add another one first.",
      });
    }
    return c.json<OkResponse>({ ok: true });
  });
