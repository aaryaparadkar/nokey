import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestApp } from "../test/app";

const dist = mkdtempSync(join(tmpdir(), "nokey-dist-"));
mkdirSync(join(dist, "assets"));
writeFileSync(join(dist, "index.html"), "<!doctype html><title>nokey</title>");
writeFileSync(join(dist, "assets", "app-abc123.js"), "console.log(1)");
writeFileSync(join(dist, "theme-init.js"), "1");
writeFileSync(join(dist, "..", "secret.txt"), "nope");
afterAll(() => {
  rmSync(dist, { recursive: true, force: true });
  rmSync(join(dist, "..", "secret.txt"), { force: true });
});

const common = (res: Response) => {
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(res.headers.get("x-frame-options")).toBe("DENY");
  expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
  expect(res.headers.get("permissions-policy")).toContain("publickey-credentials-get=(self)");
  expect(res.headers.get("cross-origin-opener-policy")).toBe("same-origin");
};

describe("security headers", () => {
  test("API responses: locked-down CSP, no HSTS in dev", async () => {
    const { req } = await createTestApp();
    const res = await req("GET", "/api/health");
    common(res);
    expect(res.headers.get("content-security-policy")).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
    expect(res.headers.get("strict-transport-security")).toBeNull();
  });

  test("errors get them too", async () => {
    const { req } = await createTestApp();
    const res = await req("GET", "/api/nope");
    expect(res.status).toBe(404);
    common(res);
  });

  test("HSTS and upgrade-insecure-requests in production", async () => {
    const { req } = await createTestApp({ hsts: true, webDist: dist });
    expect((await req("GET", "/api/health")).headers.get("strict-transport-security")).toContain(
      "max-age=63072000",
    );
    const html = await req("GET", "/");
    expect(html.headers.get("content-security-policy")).toContain("upgrade-insecure-requests");
  });

  test("/raw keeps its own sandbox CSP", async () => {
    const { req } = await createTestApp();
    const p = (await (await req("POST", "/api/pastes", { body: { content: "x" } })).json()) as {
      id: string;
    };
    const res = await req("GET", `/raw/${p.id}`);
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    common(res);
  });
});

describe("web app serving", () => {
  let req: Awaited<ReturnType<typeof createTestApp>>["req"];
  beforeAll(async () => {
    ({ req } = await createTestApp({ webDist: dist }));
  });

  test("index.html gets the strict app CSP", async () => {
    const res = await req("GET", "/");
    expect(res.status).toBe(200);
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(res.headers.get("cache-control")).toBe("no-cache");
    common(res);
  });

  test("client routes fall back to index.html", async () => {
    for (const path of ["/me", "/p/abcdefghij", "/new"]) {
      const res = await req("GET", path);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("<title>nokey</title>");
    }
  });

  test("hashed assets are immutable; root files are not", async () => {
    const a = await req("GET", "/assets/app-abc123.js");
    expect(a.status).toBe(200);
    expect(a.headers.get("cache-control")).toContain("immutable");
    const t = await req("GET", "/theme-init.js");
    expect(t.headers.get("cache-control")).toBe("no-cache");
  });

  test("missing files 404, and no escaping the dist folder", async () => {
    expect((await req("GET", "/assets/missing.js")).status).toBe(404);
    for (const path of ["/../secret.txt", "/%2e%2e/secret.txt", "/assets/..%2f..%2fsecret.txt"]) {
      const res = await req("GET", path);
      expect(await res.text()).not.toContain("nope");
    }
  });

  test("API routes still win", async () => {
    expect(await (await req("GET", "/api/health")).json()).toEqual({ ok: true });
  });
});
