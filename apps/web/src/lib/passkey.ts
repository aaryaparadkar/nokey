import type {
  AddPasskeyVerifyRequest,
  LoginVerifyRequest,
  Passkey,
  PublicUser,
  RegisterVerifyRequest,
} from "@nokey/shared";
import {
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
  WebAuthnError,
} from "@simplewebauthn/browser";
import { ApiError, api } from "./api";
import { type CeremonyKind, startCeremony } from "./ceremony-log";

export const supportsPasskeys = () => browserSupportsWebAuthn();
export const hasPlatformAuthenticator = () => platformAuthenticatorIsAvailable();
export const supportsPasskeyAutofill = () =>
  supportsPasskeys() ? browserSupportsWebAuthnAutofill() : Promise.resolve(false);

/** Thrown for errors we want to show to the user as-is. */
export class PasskeyError extends Error {
  constructor(
    message: string,
    readonly kind:
      | "cancelled"
      | "unsupported"
      | "already_registered"
      | "not_recognized"
      | "server"
      | "unknown",
  ) {
    super(message);
    this.name = "PasskeyError";
  }
}

/** Translate the many ways a WebAuthn ceremony can fail into something a human can read. */
export function toPasskeyError(e: unknown): PasskeyError {
  if (e instanceof PasskeyError) return e;
  if (e instanceof ApiError) {
    if (e.code === "conflict") return new PasskeyError(e.message, "already_registered");
    if (e.status === 401) return new PasskeyError(e.message, "not_recognized");
    return new PasskeyError(e.message, "server");
  }
  if (e instanceof WebAuthnError) {
    switch (e.code) {
      case "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED":
        return new PasskeyError("This device already has a nokey passkey.", "already_registered");
      case "ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT":
        return new PasskeyError(
          "This authenticator can't store passkeys. Try your phone or a password manager.",
          "unsupported",
        );
      case "ERROR_INVALID_DOMAIN":
      case "ERROR_INVALID_RP_ID":
        return new PasskeyError("This site's passkey configuration is invalid.", "server");
      case "ERROR_CEREMONY_ABORTED":
        return new PasskeyError("Passkey request was cancelled.", "cancelled");
    }
  }
  if (e instanceof Error) {
    // NotAllowedError covers both "user cancelled" and "timed out"; browsers don't tell them apart.
    if (e.name === "NotAllowedError" || e.name === "AbortError") {
      return new PasskeyError("Passkey request was cancelled or timed out.", "cancelled");
    }
    if (e.name === "InvalidStateError") {
      return new PasskeyError("This device already has a nokey passkey.", "already_registered");
    }
    if (e.name === "NotSupportedError") {
      return new PasskeyError("Your browser or device doesn't support passkeys.", "unsupported");
    }
  }
  return new PasskeyError("Something went wrong with your passkey.", "unknown");
}

/**
 * Run one ceremony in three stages (server options, browser/authenticator,
 * server verify) and record each in the inspector's log.
 */
async function ceremony<O, R, T>(
  kind: CeremonyKind,
  label: string,
  steps: {
    options: () => Promise<O>;
    browser: (options: O) => Promise<R>;
    verify: (response: R) => Promise<T>;
  },
  { keepCancelled = true }: { keepCancelled?: boolean } = {},
): Promise<T> {
  const log = startCeremony(kind, label);
  let stage: "options" | "browser" | "server" = "options";
  try {
    const options = await steps.options();
    log.options(options);
    stage = "browser";
    const response = await steps.browser(options);
    log.response(response);
    stage = "server";
    const result = await steps.verify(response);
    log.done();
    return result;
  } catch (e) {
    const err = toPasskeyError(e);
    if (err.kind === "cancelled" && !keepCancelled) log.discard();
    else log.fail(stage, err.message);
    throw err;
  }
}

/** Full registration ceremony: options → authenticator → verify. */
export async function registerPasskey(handle?: string): Promise<PublicUser> {
  if (!supportsPasskeys()) {
    throw new PasskeyError("Your browser doesn't support passkeys.", "unsupported");
  }
  return ceremony("registration", "Create account", {
    options: () => api.registerOptions(handle ? { handle } : {}),
    browser: (options) =>
      startRegistration({
        optionsJSON: options as unknown as PublicKeyCredentialCreationOptionsJSON,
      }),
    verify: async (response) =>
      (
        await api.registerVerify({
          handle,
          response: response as unknown as RegisterVerifyRequest["response"],
        })
      ).user,
  });
}

/** Add another passkey to the signed-in account: options → authenticator → verify. */
export async function addPasskey(nickname?: string): Promise<Passkey> {
  if (!supportsPasskeys()) {
    throw new PasskeyError("Your browser doesn't support passkeys.", "unsupported");
  }
  try {
    return await ceremony("registration", "Add passkey", {
      options: api.addPasskeyOptions,
      browser: (options) =>
        startRegistration({
          optionsJSON: options as unknown as PublicKeyCredentialCreationOptionsJSON,
        }),
      verify: async (response) =>
        (
          await api.addPasskeyVerify({
            nickname,
            response: response as unknown as AddPasskeyVerifyRequest["response"],
          })
        ).passkey,
    });
  } catch (e) {
    if (e instanceof PasskeyError && e.kind === "already_registered") {
      throw new PasskeyError(
        "This device or password manager already has a passkey for your account.",
        "already_registered",
      );
    }
    throw e;
  }
}

async function authenticate(useBrowserAutofill: boolean): Promise<PublicUser> {
  if (!supportsPasskeys()) {
    throw new PasskeyError("Your browser doesn't support passkeys.", "unsupported");
  }
  // Starting any ceremony aborts the previous one, so clicking the button
  // while an autofill request is pending simply takes over.
  return ceremony(
    "authentication",
    useBrowserAutofill ? "Sign in (autofill)" : "Sign in",
    {
      options: api.loginOptions,
      browser: (options) =>
        startAuthentication({
          optionsJSON: options as unknown as PublicKeyCredentialRequestOptionsJSON,
          useBrowserAutofill,
        }),
      verify: async (response) =>
        (
          await api.loginVerify({
            response: response as unknown as LoginVerifyRequest["response"],
          })
        ).user,
    },
    { keepCancelled: !useBrowserAutofill },
  );
}

/** Full usernameless sign-in ceremony: options → pick passkey → verify. */
export const signInWithPasskey = () => authenticate(false);

/**
 * Conditional UI: arms a sign-in request that waits silently until the user
 * picks a passkey from the autofill dropdown of an
 * `<input autocomplete="username webauthn">`. Resolves with the user, or with
 * null if it was cancelled (unmount, or the button took over).
 */
export async function armPasskeyAutofill(): Promise<PublicUser | null> {
  if (!(await supportsPasskeyAutofill())) return null;
  try {
    return await authenticate(true);
  } catch (e) {
    if (e instanceof PasskeyError && e.kind === "cancelled") return null;
    throw e;
  }
}

/** Abort whatever ceremony is pending (e.g. on unmount). */
export const cancelPasskeyCeremony = () => WebAuthnAbortService.cancelCeremony();
