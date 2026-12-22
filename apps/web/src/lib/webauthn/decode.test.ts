import { describe, expect, test } from "bun:test";
import { FLAGS, SoftAuthenticator } from "../../../../server/src/test/soft-authenticator";
import { CborError, decodeCbor } from "./cbor";
import {
  clientChecks,
  decodeClientData,
  fromB64url,
  parseAttestationObject,
  parseAuthenticatorData,
  sha256,
  toHex,
} from "./decode";

const ORIGIN = "http://localhost:5173";
const challenge = "dGVzdC1jaGFsbGVuZ2UtMzItYnl0ZXMtbG9uZy0tLS0";
const createOptions = { challenge, rp: { id: "localhost" }, user: { id: "dXNlcg" } };

describe("cbor", () => {
  test("decodes the shapes WebAuthn uses", () => {
    // {"fmt": "none", 1: -7, "b": h'0102', "a": [true, null]}
    const bytes = Uint8Array.from([
      0xa4, 0x63, 0x66, 0x6d, 0x74, 0x64, 0x6e, 0x6f, 0x6e, 0x65, 0x01, 0x26, 0x61, 0x62, 0x42,
      0x01, 0x02, 0x61, 0x61, 0x82, 0xf5, 0xf6,
    ]);
    const { value, length } = decodeCbor(bytes);
    expect(length).toBe(bytes.length);
    const m = value as Map<unknown, unknown>;
    expect(m.get("fmt")).toBe("none");
    expect(m.get(1)).toBe(-7);
    expect(m.get("b")).toEqual(Uint8Array.from([1, 2]));
    expect(m.get("a")).toEqual([true, null]);
  });

  test("multi-byte lengths and ints", () => {
    expect(decodeCbor(Uint8Array.from([0x19, 0x01, 0x00])).value).toBe(256);
    expect(decodeCbor(Uint8Array.from([0x38, 0x18])).value).toBe(-25);
    const long = decodeCbor(Uint8Array.from([0x58, 0x20, ...new Uint8Array(32)])).value;
    expect((long as Uint8Array).length).toBe(32);
  });

  test("rejects truncated and unsupported input instead of looping", () => {
    expect(() => decodeCbor(Uint8Array.from([0x58, 0x20, 1]))).toThrow(CborError);
    expect(() => decodeCbor(Uint8Array.from([0xfb, 0, 0]))).toThrow(CborError); // float
    expect(() => decodeCbor(Uint8Array.from([0x9f]))).toThrow(CborError); // indefinite array
    expect(() => decodeCbor(new Uint8Array(40).fill(0x81))).toThrow(CborError); // too deep
  });
});

describe("registration response", () => {
  test("decodes clientData, flags, AAGUID, credential id and the COSE key", async () => {
    const authn = new SoftAuthenticator();
    const res = await authn.create(createOptions, {
      origin: ORIGIN,
      flags: FLAGS.UP | FLAGS.UV | FLAGS.BE | FLAGS.BS | FLAGS.AT,
    });

    const clientData = decodeClientData(res.response.clientDataJSON);
    expect(clientData).toMatchObject({ type: "webauthn.create", challenge, origin: ORIGIN });

    const att = parseAttestationObject(res.response.attestationObject);
    expect(att.fmt).toBe("none");
    expect(att.attStmtKeys).toEqual([]);
    const { authData } = att;
    expect(authData.flags).toEqual({ UP: true, UV: true, BE: true, BS: true, AT: true, ED: false });
    expect(authData.signCount).toBe(0);
    expect(authData.rpIdHash).toBe(toHex(await sha256(new TextEncoder().encode("localhost"))));
    expect(authData.attested?.aaguid).toBe("00000000-0000-0000-0000-000000000000");
    expect(authData.attested?.provider).toBeNull();
    expect(authData.attested?.credentialId).toBe(authn.id);
    expect(authData.attested?.publicKey).toMatchObject({
      kty: "EC2",
      alg: "ES256 (ECDSA P-256 + SHA-256)",
      crv: "P-256",
    });
    expect(authData.attested?.publicKey.fields.map((f) => f.label).sort()).toEqual(
      [-3, -2, -1, 1, 3].sort(),
    );
  });

  test("all checks pass for an honest ceremony", async () => {
    const res = await new SoftAuthenticator().create(createOptions, { origin: ORIGIN });
    const checks = await clientChecks("registration", {
      clientData: decodeClientData(res.response.clientDataJSON),
      authData: parseAttestationObject(res.response.attestationObject).authData,
      challenge,
      rpId: "localhost",
      origin: ORIGIN,
    });
    expect(checks.every((c) => c.ok)).toBe(true);
  });

  test("checks catch a phishing origin, a wrong RP and a missing UP flag", async () => {
    const res = await new SoftAuthenticator().create(createOptions, {
      origin: "https://evil.example",
      rpId: "evil.example",
      flags: FLAGS.AT,
    });
    const checks = await clientChecks("registration", {
      clientData: decodeClientData(res.response.clientDataJSON),
      authData: parseAttestationObject(res.response.attestationObject).authData,
      challenge,
      rpId: "localhost",
      origin: ORIGIN,
    });
    const failed = checks.filter((c) => !c.ok).map((c) => c.label);
    expect(failed).toEqual(["Origin", "RP ID hash", "User present"]);
  });
});

describe("authentication response", () => {
  test("authenticatorData has no attested key, and the counter is read", async () => {
    const authn = new SoftAuthenticator();
    await authn.create(createOptions, { origin: ORIGIN });
    authn.counter = 41;
    const res = await authn.get({ challenge, rpId: "localhost" }, { origin: ORIGIN });
    const authData = parseAuthenticatorData(fromB64url(res.response.authenticatorData));
    expect(authData.length).toBe(37);
    expect(authData.flags.AT).toBe(false);
    expect(authData.attested).toBeUndefined();
    expect(authData.signCount).toBeGreaterThanOrEqual(41);
    const checks = await clientChecks("authentication", {
      clientData: decodeClientData(res.response.clientDataJSON),
      authData,
      challenge,
      rpId: "localhost",
      origin: ORIGIN,
    });
    expect(checks.every((c) => c.ok)).toBe(true);
  });

  test("a create response checked as a get fails the type check", async () => {
    const res = await new SoftAuthenticator().create(createOptions, { origin: ORIGIN });
    const checks = await clientChecks("authentication", {
      clientData: decodeClientData(res.response.clientDataJSON),
      authData: parseAttestationObject(res.response.attestationObject).authData,
      challenge,
      rpId: "localhost",
      origin: ORIGIN,
    });
    expect(checks.find((c) => c.label === "Type")?.ok).toBe(false);
  });

  test("short authenticatorData is an error, not garbage", () => {
    expect(() => parseAuthenticatorData(new Uint8Array(20))).toThrow(/37/);
  });
});

test("provider names come through for known AAGUIDs", async () => {
  const authn = new SoftAuthenticator();
  authn.aaguid.set(Uint8Array.from(Buffer.from("fbfc3007154e4ecc8c0b6e020557d7bd", "hex")));
  const res = await authn.create(createOptions, { origin: ORIGIN });
  expect(parseAttestationObject(res.response.attestationObject).authData.attested?.provider).toBe(
    "iCloud Keychain",
  );
});
