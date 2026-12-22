import {
  type AuthenticatorTransport,
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { Db } from "../db/client";
import { type Credential, credentials, users } from "../db/schema";
import { createChallenge } from "./challenges";
import type { RelyingParty } from "./config";

export const DEFAULT_USER_NAME = "nokey user";

/**
 * Step 1: build PublicKeyCredentialCreationOptions for a brand-new account.
 * The user handle is 16 random bytes; it becomes users.id (base64url) only if verify succeeds.
 */
export async function beginRegistration(db: Db, rp: RelyingParty, handle?: string) {
  const userHandle = crypto.getRandomValues(new Uint8Array(16));
  const userId = Buffer.from(userHandle).toString("base64url");
  const challenge = await createChallenge(db, "registration", { userId });

  const options = await generateRegistrationOptions({
    rpName: rp.name,
    rpID: rp.id,
    userID: userHandle,
    userName: handle ?? DEFAULT_USER_NAME,
    userDisplayName: handle ?? DEFAULT_USER_NAME,
    // Pass raw bytes so options.challenge === our stored base64url string.
    challenge: Buffer.from(challenge.challenge, "base64url"),
    attestationType: "none",
    authenticatorSelection: {
      residentKey: "required", // discoverable → usernameless sign-in
      userVerification: "preferred",
    },
    timeout: 120_000,
  });

  return { options, challengeId: challenge.id };
}

type VerifyFailure = { ok: false; reason: "verification_failed"; message: string };

/** Verify an attestation against the stored challenge, our origins and RP ID. */
async function verifyAttestation(
  rp: RelyingParty,
  expectedChallenge: string,
  response: RegistrationResponseJSON,
) {
  try {
    const v = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: rp.origins,
      expectedRPID: rp.id,
      requireUserVerification: false,
    });
    if (v.verified) return { ok: true as const, info: v.registrationInfo };
    return {
      ok: false,
      reason: "verification_failed",
      message: "Verification failed",
    } as VerifyFailure;
  } catch (e) {
    return {
      ok: false,
      reason: "verification_failed",
      message: e instanceof Error ? e.message : "Verification failed",
    } as VerifyFailure;
  }
}

export type RegistrationResult =
  | { ok: true; user: { id: string; handle: string | null } }
  | { ok: false; reason: "verification_failed" | "already_registered"; message: string };

/**
 * Step 2: verify the authenticator's attestation against the consumed challenge,
 * then create the user and their first credential atomically.
 */
export async function finishRegistration(
  db: Db,
  rp: RelyingParty,
  {
    expectedChallenge,
    userId,
    response,
    handle,
  }: {
    expectedChallenge: string;
    userId: string;
    response: RegistrationResponseJSON;
    handle?: string;
  },
): Promise<RegistrationResult> {
  const verified = await verifyAttestation(rp, expectedChallenge, response);
  if (!verified.ok) return verified;
  const { credential, credentialDeviceType, credentialBackedUp, aaguid } = verified.info;

  try {
    const user = await db.transaction(async (tx) => {
      const u = await tx
        .insert(users)
        .values({ id: userId, handle: handle ?? null })
        .returning()
        .get();
      await tx
        .insert(credentials)
        .values({
          id: credential.id,
          userId: u.id,
          publicKey: Buffer.from(credential.publicKey),
          counter: credential.counter,
          transports: credential.transports ?? null,
          deviceType: credentialDeviceType,
          backedUp: credentialBackedUp,
          aaguid,
        })
        .run();
      return u;
    });
    return { ok: true, user: { id: user.id, handle: user.handle } };
  } catch (e) {
    if (isUniqueViolation(e)) {
      return { ok: false, reason: "already_registered", message: "Passkey already registered" };
    }
    throw e;
  }
}

/**
 * Add another passkey to a signed-in account. Same user handle as the
 * account's existing passkeys (users.id is that handle, base64url), so the
 * authenticator files it under the same account; excludeCredentials makes an
 * authenticator that already holds one refuse instead of making a duplicate.
 */
export async function beginAddPasskey(
  db: Db,
  rp: RelyingParty,
  user: { id: string; handle: string | null },
  existing: { id: string; transports: string[] | null }[],
) {
  const challenge = await createChallenge(db, "registration", { userId: user.id });
  const options = await generateRegistrationOptions({
    rpName: rp.name,
    rpID: rp.id,
    userID: Buffer.from(user.id, "base64url"),
    userName: user.handle ?? DEFAULT_USER_NAME,
    userDisplayName: user.handle ?? DEFAULT_USER_NAME,
    challenge: Buffer.from(challenge.challenge, "base64url"),
    attestationType: "none",
    excludeCredentials: existing.map((c) => ({
      id: c.id,
      transports: (c.transports ?? undefined) as AuthenticatorTransport[] | undefined,
    })),
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
    timeout: 120_000,
  });
  return { options, challengeId: challenge.id };
}

export type AddPasskeyResult =
  | { ok: true; credential: Credential }
  | { ok: false; reason: "verification_failed" | "already_registered"; message: string };

export async function finishAddPasskey(
  db: Db,
  rp: RelyingParty,
  {
    expectedChallenge,
    userId,
    response,
    nickname,
  }: {
    expectedChallenge: string;
    userId: string;
    response: RegistrationResponseJSON;
    nickname?: string;
  },
): Promise<AddPasskeyResult> {
  const verified = await verifyAttestation(rp, expectedChallenge, response);
  if (!verified.ok) return verified;
  const { credential, credentialDeviceType, credentialBackedUp, aaguid } = verified.info;
  try {
    const row = await db
      .insert(credentials)
      .values({
        id: credential.id,
        userId,
        publicKey: Buffer.from(credential.publicKey),
        counter: credential.counter,
        transports: credential.transports ?? null,
        deviceType: credentialDeviceType,
        backedUp: credentialBackedUp,
        aaguid,
        nickname: nickname ?? null,
      })
      .returning()
      .get();
    return { ok: true, credential: row };
  } catch (e) {
    if (isUniqueViolation(e)) {
      return { ok: false, reason: "already_registered", message: "Passkey already registered" };
    }
    throw e;
  }
}

/** Drizzle wraps the driver's error, so look down the `cause` chain for SQLite's message. */
function isUniqueViolation(e: unknown): boolean {
  for (let err = e; err instanceof Error; err = err.cause) {
    if (/UNIQUE|PRIMARY KEY|SQLITE_CONSTRAINT/i.test(err.message)) return true;
  }
  return false;
}
