import { describe, expect, test } from "bun:test";
import { decryptPaste, E2E_CONTENT, E2EError, encryptPaste, generateKey } from "./e2e";
import { CreatePasteRequest } from "./schemas/paste";

describe("e2e paste crypto", () => {
  test("round-trips title, content and language", async () => {
    const key = generateKey();
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const payload = { title: "Secret ✨", content: "line 1\nline 2 ü", language: "rust" };
    const ct = await encryptPaste(payload, key);
    expect(ct).toMatch(E2E_CONTENT);
    expect(ct).not.toContain("Secret");
    expect(await decryptPaste(ct, key)).toEqual(payload);
  });

  test("a fresh IV each time", async () => {
    const key = generateKey();
    const p = { content: "same", language: "plaintext" };
    expect(await encryptPaste(p, key)).not.toBe(await encryptPaste(p, key));
  });

  test("wrong key, tampering and bad keys fail with E2EError", async () => {
    const key = generateKey();
    const ct = await encryptPaste({ content: "x", language: "plaintext" }, key);
    await expect(decryptPaste(ct, generateKey())).rejects.toBeInstanceOf(E2EError);
    const flipped = ct.slice(0, -2) + (ct.at(-2) === "A" ? "B" : "A") + ct.at(-1);
    await expect(decryptPaste(flipped, key)).rejects.toBeInstanceOf(E2EError);
    await expect(decryptPaste(ct, "short")).rejects.toBeInstanceOf(E2EError);
    await expect(decryptPaste("plain text", key)).rejects.toBeInstanceOf(E2EError);
  });

  test("schema: encrypted pastes must be ciphertext with no title or language", async () => {
    const content = await encryptPaste({ content: "x", language: "go" }, generateKey());
    expect(CreatePasteRequest.safeParse({ content, encrypted: true }).success).toBe(true);
    expect(CreatePasteRequest.safeParse({ content: "hi", encrypted: true }).success).toBe(false);
    expect(CreatePasteRequest.safeParse({ content, encrypted: true, title: "t" }).success).toBe(
      false,
    );
    expect(CreatePasteRequest.safeParse({ content, encrypted: true, language: "go" }).success).toBe(
      false,
    );
  });
});
