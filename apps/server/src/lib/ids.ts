/** Random base64url id. 16 bytes = 128 bits of entropy. */
export function randomId(bytes = 16): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString("base64url");
}

const SLUG_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/**
 * nanoid-style URL slug. 64-char alphabet means each random byte maps to a
 * character with `& 63`, no modulo bias. 10 chars = 60 bits, plenty for
 * unguessable unlisted links.
 */
export function slugId(length = 10): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = "";
  for (const b of bytes) out += SLUG_ALPHABET[b & 63];
  return out;
}
