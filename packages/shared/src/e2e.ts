/**
 * End-to-end encrypted pastes. The browser encrypts title, content and
 * language with AES-256-GCM before upload; the key travels only in the URL
 * fragment (#...), which browsers never send to the server.
 *
 * Wire format of the stored content: "v1." + base64url(iv[12] || ciphertext+tag).
 * Uses WebCrypto, so it runs in browsers and in Bun alike.
 */

export const E2E_PREFIX = "v1.";
export const E2E_CONTENT = /^v1\.[A-Za-z0-9_-]{38,}$/;

export interface E2EPayload {
  title?: string;
  content: string;
  language: string;
}

export class E2EError extends Error {
  override name = "E2EError";
}

const IV_BYTES = 12;

const toB64url = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const fromB64url = (s: string) => {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new E2EError("Not base64url");
  let bin: string;
  try {
    bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  } catch {
    throw new E2EError("Not base64url");
  }
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function importKey(key: string) {
  const raw = fromB64url(key);
  if (raw.byteLength !== 32) throw new E2EError("The key must be 32 bytes");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** A fresh random 256-bit key, base64url (43 chars). */
export function generateKey(): string {
  return toB64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function encryptPaste(payload: E2EPayload, key: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const plain = new TextEncoder().encode(JSON.stringify(payload));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await importKey(key), plain),
  );
  const out = new Uint8Array(IV_BYTES + ct.byteLength);
  out.set(iv);
  out.set(ct, IV_BYTES);
  return E2E_PREFIX + toB64url(out);
}

/** Throws E2EError when the key is wrong or the data was tampered with. */
export async function decryptPaste(stored: string, key: string): Promise<E2EPayload> {
  if (!E2E_CONTENT.test(stored)) throw new E2EError("Not an encrypted paste");
  const bytes = fromB64url(stored.slice(E2E_PREFIX.length));
  const cryptoKey = await importKey(key);
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(0, IV_BYTES) },
      cryptoKey,
      bytes.slice(IV_BYTES),
    );
  } catch {
    throw new E2EError("Wrong key, or the paste was altered");
  }
  const data = JSON.parse(new TextDecoder().decode(plain)) as Partial<E2EPayload>;
  if (typeof data.content !== "string" || typeof data.language !== "string") {
    throw new E2EError("Malformed paste");
  }
  return {
    content: data.content,
    language: data.language,
    ...(typeof data.title === "string" && data.title ? { title: data.title } : {}),
  };
}
