import { beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CreateApiTokenResponse } from "@nokey/shared";
import { createTestApp } from "../../server/src/test/app";
import { signUp } from "../../server/src/test/helpers";
import { guessLanguage, type Io, parseTarget, run } from "./cli";

const URL_ = "http://nokey.test";
let t: Awaited<ReturnType<typeof createTestApp>>;
let dir: string;

beforeEach(async () => {
  t = await createTestApp();
  dir = mkdtempSync(join(tmpdir(), "nokey-cli-"));
});

async function cli(args: string[], stdin?: string, env: Record<string, string> = {}) {
  let out = "";
  let err = "";
  const io: Io = {
    fetch: (url, init) => t.app.request(url.replace(URL_, ""), init),
    env: { NOKEY_CONFIG: join(dir, "config.json"), NOKEY_URL: URL_, ...env },
    stdin: () => (stdin === undefined ? null : Promise.resolve(stdin)),
    out: (s) => {
      out += s;
    },
    err: (s) => {
      err += s;
    },
  };
  const code = await run(args, io);
  return { code, out, err };
}

async function login() {
  await signUp(t.req);
  const res = await t.req("POST", "/api/me/tokens", { body: { name: "cli" } });
  const { token } = (await res.json()) as CreateApiTokenResponse;
  const r = await cli(["login", token]);
  expect(r.code).toBe(0);
  return token;
}

describe("nokey CLI", () => {
  test("anonymous paste from stdin, then get", async () => {
    const r = await cli([], "hello from stdin");
    expect(r.code).toBe(0);
    const link = r.out.trim();
    expect(link).toMatch(/^http:\/\/nokey\.test\/p\/[A-Za-z0-9_-]{10}$/);
    expect((await cli(["get", link])).out).toBe("hello from stdin\n");
  });

  test("login saves the token with mode 600; ls, whoami, rm work", async () => {
    await login();
    expect(statSync(join(dir, "config.json")).mode & 0o777).toBe(0o600);
    expect((await cli(["whoami"])).out).toContain("on http://nokey.test");
    const file = join(dir, "main.rs");
    writeFileSync(file, "fn main() {}");
    const link = (await cli(["new", file, "-t", "Rusty", "-v", "private"])).out.trim();
    const { id } = parseTarget(link);
    const ls = await cli(["ls"]);
    expect(ls.out).toContain(id);
    expect(ls.out).toContain("Rusty");
    const p = await (await t.req("GET", `/api/pastes/${id}`)).json();
    expect(p).toMatchObject({ language: "rust", visibility: "private" });
    expect((await cli(["rm", id])).out).toBe(`Deleted ${id}\n`);
    expect((await cli(["ls"])).out).toBe("No pastes yet.\n");
  });

  test("encrypted: server holds ciphertext, the link decrypts", async () => {
    const link = (await cli(["-e", "-t", "secret"], "classified")).out.trim();
    const { id, key } = parseTarget(link);
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const raw = await (await t.app.request(`/raw/${id}`)).text();
    expect(raw).toStartWith("v1.");
    expect(raw).not.toContain("classified");
    expect((await cli(["get", link])).out).toBe("classified\n");
    const nokey = await cli(["get", id]);
    expect([nokey.code, nokey.err]).toEqual([1, expect.stringContaining("#key")]);
  });

  test("burn after reading needs --open", async () => {
    const link = (await cli(["-b"], "once")).out.trim();
    expect((await cli(["get", link])).code).toBe(1);
    expect((await cli(["get", "--open", link])).out).toBe("once\n");
    expect((await cli(["get", link])).err).toContain("not found");
  });

  test("errors are friendly", async () => {
    expect((await cli([])).err).toContain("Nothing to paste");
    expect((await cli(["ls"])).err).toContain("Not signed in");
    expect((await cli(["-x", "5y"], "x")).err).toContain("--expires");
    expect((await cli(["login", `nk_${"A".repeat(43)}`])).err).toContain("Invalid or revoked");
    expect((await cli(["--nope"], "x")).code).toBe(2);
    expect((await cli(["ls"], undefined, { NOKEY_TOKEN: "nk_bad" })).err).toContain("Invalid");
  });

  test("guessLanguage", () => {
    expect(guessLanguage("a/b/Dockerfile")).toBe("dockerfile");
    expect(guessLanguage("x.TS")).toBe("typescript");
    expect(guessLanguage("notes")).toBe("plaintext");
  });
});
