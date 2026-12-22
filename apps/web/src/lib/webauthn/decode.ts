import { providerName } from "@nokey/shared";
import { type CborValue, decodeCbor } from "./cbor";

/**
 * Decoders that turn the opaque base64url blobs of a WebAuthn ceremony into
 * something a person can read. Pure functions, no DOM: the inspector page
 * renders their output, and tests run them against the soft authenticator.
 */

export const fromB64url = (s: string) => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
export const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
export const sha256 = async (b: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", b as BufferSource));

export type ClientData = {
  type: string;
  challenge: string;
  origin: string;
  crossOrigin?: boolean;
  [k: string]: unknown;
};

export const decodeClientData = (b64: string): ClientData =>
  JSON.parse(new TextDecoder().decode(fromB64url(b64)));

/** The flags byte of authenticatorData, bit by bit (WebAuthn §6.1). */
export const FLAG_BITS = [
  {
    bit: 0,
    key: "UP",
    name: "User present",
    about: "Someone touched or confirmed on the authenticator.",
  },
  {
    bit: 2,
    key: "UV",
    name: "User verified",
    about: "They also proved who they are: fingerprint, face or PIN.",
  },
  {
    bit: 3,
    key: "BE",
    name: "Backup eligible",
    about: "This passkey can be synced to other devices.",
  },
  {
    bit: 4,
    key: "BS",
    name: "Backed up",
    about: "It is synced right now (iCloud, Google, a password manager).",
  },
  {
    bit: 6,
    key: "AT",
    name: "Attested credential data",
    about: "A new public key follows: only at registration.",
  },
  {
    bit: 7,
    key: "ED",
    name: "Extension data",
    about: "Extension outputs follow the other fields.",
  },
] as const;

const COSE_ALGS: Record<number, string> = {
  [-7]: "ES256 (ECDSA P-256 + SHA-256)",
  [-8]: "EdDSA (Ed25519)",
  [-35]: "ES384",
  [-36]: "ES512",
  [-257]: "RS256 (RSASSA-PKCS1-v1_5 + SHA-256)",
  [-37]: "PS256",
  [-48]: "ML-DSA-44",
};
const COSE_KTY: Record<number, string> = { 1: "OKP", 2: "EC2", 3: "RSA", 7: "AKP" };
const COSE_CRV: Record<number, string> = { 1: "P-256", 2: "P-384", 3: "P-521", 6: "Ed25519" };

export const algName = (alg: number) => COSE_ALGS[alg] ?? `COSE algorithm ${alg}`;

export type CosePublicKey = {
  kty: string;
  alg: string | null;
  crv: string | null;
  /** Every label in the key map, as written (1 = kty, 3 = alg, -1 = crv, -2 = x, -3 = y). */
  fields: { label: number; value: string }[];
};

function describeCose(map: Map<CborValue, CborValue>): CosePublicKey {
  const num = (k: number) => {
    const v = map.get(k);
    return typeof v === "number" ? v : null;
  };
  const kty = num(1);
  const alg = num(3);
  const crv = kty === 2 || kty === 1 ? num(-1) : null;
  return {
    kty: kty === null ? "?" : (COSE_KTY[kty] ?? String(kty)),
    alg: alg === null ? null : algName(alg),
    crv: crv === null ? null : (COSE_CRV[crv] ?? String(crv)),
    fields: [...map].map(([label, value]) => ({
      label: Number(label),
      value: value instanceof Uint8Array ? `${value.length} bytes: ${toHex(value)}` : String(value),
    })),
  };
}

export type AuthenticatorData = {
  rpIdHash: string;
  flagsByte: number;
  flags: Record<(typeof FLAG_BITS)[number]["key"], boolean>;
  signCount: number;
  attested?: {
    aaguid: string;
    provider: string | null;
    credentialId: string;
    publicKey: CosePublicKey;
  };
  length: number;
};

const uuid = (b: Uint8Array) => {
  const h = toHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
const b64url = (b: Uint8Array) =>
  btoa(String.fromCharCode(...b))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/**
 * authenticatorData layout: rpIdHash (32) | flags (1) | signCount (4, big-endian)
 * | [aaguid (16) | credIdLen (2) | credId | COSE key] | [extensions].
 */
export function parseAuthenticatorData(bytes: Uint8Array): AuthenticatorData {
  if (bytes.length < 37)
    throw new Error(`authenticatorData is ${bytes.length} bytes; at least 37 expected`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const flagsByte = bytes[32] ?? 0;
  const flags = Object.fromEntries(
    FLAG_BITS.map((f) => [f.key, (flagsByte & (1 << f.bit)) !== 0]),
  ) as AuthenticatorData["flags"];
  const out: AuthenticatorData = {
    rpIdHash: toHex(bytes.subarray(0, 32)),
    flagsByte,
    flags,
    signCount: view.getUint32(33),
    length: bytes.length,
  };
  if (flags.AT) {
    const aaguid = uuid(bytes.subarray(37, 53));
    const idLen = view.getUint16(53);
    const credentialId = b64url(bytes.subarray(55, 55 + idLen));
    const { value } = decodeCbor(bytes.subarray(55 + idLen));
    if (!(value instanceof Map)) throw new Error("Credential public key is not a COSE map");
    out.attested = {
      aaguid,
      provider: providerName(aaguid),
      credentialId,
      publicKey: describeCose(value),
    };
  }
  return out;
}

export type AttestationObject = {
  fmt: string;
  attStmtKeys: string[];
  authData: AuthenticatorData;
};

export function parseAttestationObject(b64: string): AttestationObject {
  const { value } = decodeCbor(fromB64url(b64));
  if (!(value instanceof Map)) throw new Error("attestationObject is not a CBOR map");
  const authData = value.get("authData");
  const attStmt = value.get("attStmt");
  if (!(authData instanceof Uint8Array)) throw new Error("attestationObject has no authData");
  return {
    fmt: String(value.get("fmt")),
    attStmtKeys: attStmt instanceof Map ? [...attStmt.keys()].map(String) : [],
    authData: parseAuthenticatorData(authData),
  };
}

export type Check = { label: string; ok: boolean; detail: string };

/** The same checks the server makes, redone in the browser so you can see each one. */
export async function clientChecks(
  kind: "registration" | "authentication",
  {
    clientData,
    authData,
    challenge,
    rpId,
    origin,
  }: {
    clientData: ClientData;
    authData: AuthenticatorData;
    challenge: string;
    rpId: string;
    /** The page's own origin: location.origin in the browser. */
    origin: string;
  },
): Promise<Check[]> {
  const expectedType = kind === "registration" ? "webauthn.create" : "webauthn.get";
  const rpHash = toHex(await sha256(new TextEncoder().encode(rpId)));
  return [
    {
      label: "Type",
      ok: clientData.type === expectedType,
      detail: `${clientData.type}, expected ${expectedType}`,
    },
    {
      label: "Challenge",
      ok: clientData.challenge === challenge,
      detail: "The browser signed the exact challenge the server issued.",
    },
    {
      label: "Origin",
      ok: clientData.origin === origin,
      detail: `${clientData.origin}. A phishing site would show its own origin here.`,
    },
    {
      label: "RP ID hash",
      ok: authData.rpIdHash === rpHash,
      detail: `SHA-256("${rpId}") matches what the authenticator signed.`,
    },
    {
      label: "User present",
      ok: authData.flags.UP,
      detail: authData.flags.UP ? "Flag UP is set." : "Flag UP is missing.",
    },
  ];
}
